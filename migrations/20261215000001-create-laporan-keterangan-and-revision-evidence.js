'use strict';

// [MODIFIKASI] Buat tabel laporan_keterangan (per user) dan kolom evidence.revision_round untuk riwayat revisi bukti
module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    const tableNames = tables.map((t) => (typeof t === 'string' ? t : t.tableName));

    if (!tableNames.includes('laporan_keterangan')) {
      await queryInterface.createTable('laporan_keterangan', {
        id_keterangan: {
          type: Sequelize.UUID,
          allowNull: false,
          primaryKey: true,
          defaultValue: Sequelize.UUIDV4
        },
        id_laporan: {
          type: Sequelize.STRING(50),
          allowNull: false,
          references: {
            model: 'laporan',
            key: 'id_laporan'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        id_nik: {
          type: Sequelize.STRING(50),
          allowNull: false,
          references: {
            model: 'users',
            key: 'id_nik'
          },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT'
        },
        keterangan: {
          type: Sequelize.TEXT,
          allowNull: false,
          defaultValue: ''
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
        }
      });

      await queryInterface.addConstraint('laporan_keterangan', {
        fields: ['id_laporan', 'id_nik'],
        type: 'unique',
        name: 'uq_laporan_keterangan_laporan_nik'
      });

      await queryInterface.addIndex('laporan_keterangan', ['id_laporan'], {
        name: 'idx_laporan_keterangan_laporan'
      });
    }

    const evidenceCols = await queryInterface.describeTable('evidence');
    if (!evidenceCols.revision_round) {
      await queryInterface.addColumn('evidence', 'revision_round', {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      });
    }

    // Backfill keterangan_tindakan yang sudah ada ke laporan_keterangan berdasarkan pelaku update terakhir/PIC pertama
    await queryInterface.sequelize.query(`
      INSERT INTO laporan_keterangan (
        id_keterangan,
        id_laporan,
        id_nik,
        keterangan,
        created_at,
        updated_at
      )
      SELECT
        gen_random_uuid(),
        src.id_laporan,
        src.id_nik,
        src.keterangan,
        src.created_at,
        src.updated_at
      FROM (
        SELECT
          l.id_laporan,
          COALESCE(
            (
              SELECT h.actor_id
              FROM laporan_history h
              WHERE h.id_laporan = l.id_laporan
                AND h.activity_type = 'UPDATE_TINDAK_LANJUT'
                AND h.actor_id IS NOT NULL
              ORDER BY h.created_at DESC
              LIMIT 1
            ),
            (
              SELECT lp.id_nik_pic
              FROM laporan_pic lp
              WHERE lp.id_laporan = l.id_laporan
              ORDER BY lp.assigned_at ASC NULLS LAST, lp.created_at ASC
              LIMIT 1
            ),
            l.id_nik_pelapor
          ) AS id_nik,
          BTRIM(l.keterangan_tindakan) AS keterangan,
          COALESCE(l.updated_at, l.created_at, NOW()) AS created_at,
          COALESCE(l.updated_at, l.created_at, NOW()) AS updated_at
        FROM laporan l
        WHERE l.keterangan_tindakan IS NOT NULL
          AND BTRIM(l.keterangan_tindakan) <> ''
      ) src
      WHERE src.id_nik IS NOT NULL
      ON CONFLICT (id_laporan, id_nik) DO NOTHING;
    `);

    // Backfill revision_round untuk evidence bertipe TINDAKAN
    await queryInterface.sequelize.query(`
      UPDATE evidence e
      SET revision_round = COALESCE((
        SELECT COUNT(*)::int
        FROM laporan_history h
        WHERE h.id_laporan = COALESCE(
          e.id_laporan,
          (SELECT dt.id_laporan FROM detail_tindakan dt WHERE dt.id_detail_tindakan = e.id_detail_tindakan LIMIT 1)
        )
          AND h.activity_type IN ('REJECT_REPORT', 'REOPEN_REPORT')
          AND h.created_at <= e.created_at
      ), 0)
      WHERE e.evidence_type = 'TINDAKAN'
         OR e.id_detail_tindakan IS NOT NULL;
    `);
  },

  async down(queryInterface) {
    const evidenceCols = await queryInterface.describeTable('evidence');
    if (evidenceCols.revision_round) {
      await queryInterface.removeColumn('evidence', 'revision_round');
    }

    const tables = await queryInterface.showAllTables();
    const tableNames = tables.map((t) => (typeof t === 'string' ? t : t.tableName));
    if (tableNames.includes('laporan_keterangan')) {
      await queryInterface.dropTable('laporan_keterangan');
    }
  }
};
