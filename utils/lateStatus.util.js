'use strict';

// [MODIFIKASI] Utilitas perhitungan & sinkronisasi status keterlambatan (WIB vs deadline)

/**
 * Konversi Date atau string tanggal/timestamp ke tanggal kalender WIB (YYYY-MM-DD).
 * @param {Date|string|null|undefined} dateVal
 * @returns {string|null}
 */
const toWibDateOnly = (dateVal) => {
  if (!dateVal) return null;
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(d.getTime())) return null;
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const year = wib.getUTCFullYear();
  const month = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Normalisasi kolom deadline (DATEONLY/TIMESTAMP midnight UTC dari PostgreSQL) ke YYYY-MM-DD.
 * @param {Date|string|null|undefined} deadlineVal
 * @returns {string|null}
 */
const toDeadlineDateOnly = (deadlineVal) => {
  if (!deadlineVal) return null;
  if (typeof deadlineVal === 'string') {
    const match = deadlineVal.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = deadlineVal instanceof Date ? deadlineVal : new Date(deadlineVal);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

/**
 * [MODIFIKASI] Menambah atau mengurangi jumlah hari pada string tanggal YYYY-MM-DD.
 * @param {string} ymd
 * @param {number} days
 * @returns {string|null}
 */
const addDaysYmd = (ymd, days) => {
  if (!ymd || typeof ymd !== 'string') return null;
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const utcMs = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + Number(days || 0)
  );
  return new Date(utcMs).toISOString().slice(0, 10);
};

/**
 * [MODIFIKASI] Memformat string YYYY-MM-DD menjadi DD-MM-YYYY untuk teks notifikasi.
 * @param {string} ymd
 * @returns {string}
 */
const formatDisplayDateYmd = (ymd) => {
  if (!ymd || typeof ymd !== 'string') return '';
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return ymd;
  return `${match[3]}-${match[2]}-${match[1]}`;
};

/**
 * Menentukan apakah waktu referensi melewati tanggal deadline (> tanggal deadline).
 * @param {Date|string} submittedAt
 * @param {Date|string} deadline
 * @returns {boolean}
 */
const isSubmitLate = (submittedAt, deadline) => {
  const submitYmd = toWibDateOnly(submittedAt);
  const deadlineYmd = toDeadlineDateOnly(deadline);
  if (!submitYmd || !deadlineYmd) return false;
  return submitYmd > deadlineYmd;
};

/**
 * [MODIFIKASI] Sinkronisasi otomatis status terlambat pada laporan aktif yang melewati deadline
 * tanpa menunggu penindak mengklik tombol submit.
 * Laporan yang sudah pernah disubmit/dikembalikan (RETURNED / REJECT_REPORT / REOPEN_REPORT / COMPLETED / PENDING_APPROVAL)
 * tidak diubah status terlambatnya.
 */
const syncOverdueReports = async ({ sequelize, now = new Date() } = {}) => {
  const todayWib = toWibDateOnly(now);
  if (!sequelize || !todayWib) return [];

  const [rows] = await sequelize.query(
    `UPDATE laporan
     SET is_terlambat = true,
         updated_at = NOW()
     WHERE deleted_at IS NULL
       AND status IN ('OPEN', 'IN_PROGRESS')
       AND first_submitted_at IS NULL
       AND is_terlambat = false
       AND (deadline AT TIME ZONE 'UTC')::date < CAST(:todayWib AS date)
       AND NOT EXISTS (
         SELECT 1
         FROM laporan_history h
         WHERE h.id_laporan = laporan.id_laporan
           AND h.activity_type IN ('REJECT_REPORT', 'REOPEN_REPORT')
       )
     RETURNING id_laporan;`,
    {
      replacements: { todayWib }
    }
  );

  return Array.isArray(rows) ? rows.map((row) => row.id_laporan).filter(Boolean) : [];
};

/**
 * Mencatat submit tindakan awal (PENDING_APPROVAL pertama kali) dan menentukan boolean is_terlambat.
 * Jika laporan sudah pernah disubmit atau pernah dikembalikan/direvisi (RETURNED / REJECT_REPORT / REOPEN_REPORT),
 * status is_terlambat dan first_submitted_at TIDAK akan ditimpa.
 */
const recordInitialSubmitIfNeeded = async (
  laporan,
  { oldStatus, LaporanHistory, transaction } = {}
) => {
  if (!laporan) {
    return { recorded: false, is_terlambat: false };
  }

  // Jangan timpa bila submit awal sudah tercatat
  if (laporan.first_submitted_at) {
    return { recorded: false, is_terlambat: Boolean(laporan.is_terlambat) };
  }

  // Kasus laporan dikembalikan/direvisi tidak masuk ke status terlambat baru
  if (oldStatus === 'RETURNED') {
    return { recorded: false, is_terlambat: Boolean(laporan.is_terlambat) };
  }

  if (LaporanHistory) {
    const returnCount = await LaporanHistory.count({
      where: {
        id_laporan: laporan.id_laporan,
        activity_type: ['REJECT_REPORT', 'REOPEN_REPORT']
      },
      transaction
    });
    if (returnCount > 0) {
      return { recorded: false, is_terlambat: Boolean(laporan.is_terlambat) };
    }
  }

  const now = new Date();
  const late = isSubmitLate(now, laporan.deadline);
  laporan.first_submitted_at = now;
  laporan.is_terlambat = late;

  return { recorded: true, is_terlambat: late };
};

module.exports = {
  toWibDateOnly,
  toDeadlineDateOnly,
  addDaysYmd,
  formatDisplayDateYmd,
  isSubmitLate,
  syncOverdueReports,
  recordInitialSubmitIfNeeded
};
