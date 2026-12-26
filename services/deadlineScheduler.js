'use strict';

// [MODIFIKASI] Scheduler pengecekan laporan melewati deadline & pengiriman notifikasi pengingat H-1
const { Op } = require('sequelize');
const { Laporan, LaporanPic, Notification, sequelize } = require('../models');
const { sendNotification } = require('./notificationService');
const {
  toWibDateOnly,
  addDaysYmd,
  formatDisplayDateYmd,
  syncOverdueReports
} = require('../utils/lateStatus.util');

let activeReminderPromise = Promise.resolve();
let activeMaintenancePromise = null;
let schedulerTimer = null;

const withReminderLock = (fn) => {
  const run = activeReminderPromise.then(fn, fn);
  activeReminderPromise = run.catch(() => {});
  return run;
};

/**
 * Mengirim notifikasi pengingat H-1 sebelum deadline (idempoten per laporan, target tanggal, dan penerima).
 * Target penerima: Pelapor dan seluruh PIC yang ditugaskan pada laporan berstatus OPEN, IN_PROGRESS, atau RETURNED.
 */
const sendH1DeadlineReminders = async ({ now = new Date() } = {}) => {
  return withReminderLock(async () => {
    const todayWib = toWibDateOnly(now);
    const tomorrowWib = addDaysYmd(todayWib, 1);
    if (!tomorrowWib) {
      return { targetDate: null, notifiedCount: 0 };
    }

    const deadlineDisplay = formatDisplayDateYmd(tomorrowWib);

    const reports = await Laporan.findAll({
      where: {
        status: { [Op.in]: ['OPEN', 'IN_PROGRESS', 'RETURNED'] },
        [Op.and]: [
          sequelize.where(
            sequelize.literal('("Laporan"."deadline" AT TIME ZONE \'UTC\')::date'),
            '=',
            tomorrowWib
          )
        ]
      },
      include: [
        {
          model: LaporanPic,
          as: 'penugasan_pic',
          attributes: ['id_nik_pic']
        }
      ]
    });

    let notifiedCount = 0;

    for (const report of reports) {
      const picNiks = (report.penugasan_pic || [])
        .map((item) => item.id_nik_pic)
        .filter(Boolean);
      const candidateNiks = [...new Set([report.id_nik_pelapor, ...picNiks].filter(Boolean))];
      if (!candidateNiks.length) continue;

      const existingReminders = await Notification.findAll({
        where: {
          id_laporan: report.id_laporan,
          type: 'DEADLINE_REMINDER',
          body: { [Op.like]: `%${deadlineDisplay}%` }
        },
        attributes: ['id_nik']
      });

      const alreadySentSet = new Set(existingReminders.map((row) => row.id_nik));
      const pendingNiks = candidateNiks.filter((nik) => !alreadySentSet.has(nik));
      if (!pendingNiks.length) continue;

      await sendNotification({
        id_nik_list: pendingNiks,
        id_laporan: report.id_laporan,
        title: `Pengingat Tenggat Penyelesaian (H-1): ${report.nomor_laporan}`,
        body: `Laporan "${report.perihal || report.nomor_laporan}" memiliki tenggat penyelesaian besok (${deadlineDisplay}). Mohon segera ditindaklanjuti sebelum melewati tenggat penyelesaian.`,
        type: 'DEADLINE_REMINDER'
      });

      notifiedCount += pendingNiks.length;
    }

    return { targetDate: tomorrowWib, notifiedCount };
  });
};

/**
 * Menjalankan sinkronisasi laporan terlambat dan pengiriman pengingat H-1 secara terurut.
 */
const runDeadlineMaintenance = async () => {
  if (activeMaintenancePromise) {
    return activeMaintenancePromise;
  }

  activeMaintenancePromise = (async () => {
    try {
      const overdueIds = await syncOverdueReports({ sequelize });
      const reminderResult = await sendH1DeadlineReminders();

      if (overdueIds.length > 0 || reminderResult.notifiedCount > 0) {
        console.log(
          `[DeadlineScheduler] Sync selesai: overdueUpdated=${overdueIds.length}, h1Notified=${reminderResult.notifiedCount} (target=${reminderResult.targetDate})`
        );
      }

      return { overdueIds, reminderResult };
    } catch (error) {
      console.error('[DeadlineScheduler] Error maintenance deadline:', error);
      return { overdueIds: [], reminderResult: { targetDate: null, notifiedCount: 0 } };
    } finally {
      activeMaintenancePromise = null;
    }
  })();

  return activeMaintenancePromise;
};

/**
 * Memulai scheduler pengecekan deadline secara berkala (default setiap 60 detik).
 */
const startDeadlineScheduler = ({ intervalMs } = {}) => {
  if (schedulerTimer) return schedulerTimer;

  const parsedEnvInterval = Number(process.env.DEADLINE_CHECK_INTERVAL_MS || 60000);
  const effectiveInterval = Number.isFinite(intervalMs) && intervalMs > 0
    ? intervalMs
    : (Number.isFinite(parsedEnvInterval) && parsedEnvInterval > 0 ? parsedEnvInterval : 60000);

  runDeadlineMaintenance();
  schedulerTimer = setInterval(runDeadlineMaintenance, effectiveInterval);
  return schedulerTimer;
};

module.exports = {
  sendH1DeadlineReminders,
  runDeadlineMaintenance,
  startDeadlineScheduler
};
