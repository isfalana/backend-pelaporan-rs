'use strict';

// [MODIFIKASI] Tambah kolom tgl_mulai_tindakan & tgl_selesai pada tabel laporan beserta backfill data lama
module.exports = {
  async up(queryInterface, Sequelize) {
    const tableInfo = await queryInterface.describeTable('laporan');

    if (!tableInfo.tgl_mulai_tindakan) {
      await queryInterface.addColumn('laporan', 'tgl_mulai_tindakan', {
        type: Sequelize.DATE,
        allowNull: true
      });
    }

    if (!tableInfo.tgl_selesai) {
      await queryInterface.addColumn('laporan', 'tgl_selesai', {
        type: Sequelize.DATE,
        allowNull: true
      });
    }

    // Backfill tgl_mulai_tindakan dari aktivitas tindakan paling awal
    await queryInterface.sequelize.query(`
      UPDATE laporan l
      SET tgl_mulai_tindakan = src.started_at
      FROM (
        SELECT
          r.id_laporan,
          COALESCE(
            LEAST(
              (SELECT MIN(dt.created_at) FROM detail_tindakan dt WHERE dt.id_laporan = r.id_laporan AND dt.deleted_at IS NULL),
              (SELECT MIN(h.created_at) FROM laporan_history h WHERE h.id_laporan = r.id_laporan AND h.activity_type IN ('ACTION_CREATED', 'TEMPLATE_APPLIED', 'UPDATE_TINDAK_LANJUT', 'ACTION_CHECKED')),
              r.first_submitted_at
            ),
            CASE WHEN r.status = 'COMPLETED' THEN r.approved_at ELSE NULL END
          ) AS started_at
        FROM laporan r
        WHERE r.tgl_mulai_tindakan IS NULL
      ) src
      WHERE l.id_laporan = src.id_laporan
        AND src.started_at IS NOT NULL;
    `);

    // Backfill tgl_selesai khusus laporan berstatus COMPLETED
    await queryInterface.sequelize.query(`
      UPDATE laporan l
      SET tgl_selesai = COALESCE(
        l.approved_at,
        (SELECT MAX(h.created_at) FROM laporan_history h WHERE h.id_laporan = l.id_laporan AND h.activity_type = 'APPROVE_REPORT'),
        (SELECT MAX(dt.completed_at) FROM detail_tindakan dt WHERE dt.id_laporan = l.id_laporan AND dt.deleted_at IS NULL AND dt.is_completed = true),
        l.updated_at
      )
      WHERE l.status = 'COMPLETED'
        AND l.tgl_selesai IS NULL;
    `);
  },

  async down(queryInterface) {
    const tableInfo = await queryInterface.describeTable('laporan');

    if (tableInfo.tgl_selesai) {
      await queryInterface.removeColumn('laporan', 'tgl_selesai');
    }

    if (tableInfo.tgl_mulai_tindakan) {
      await queryInterface.removeColumn('laporan', 'tgl_mulai_tindakan');
    }
  }
};
