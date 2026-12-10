'use strict';

// [MODIFIKASI] Migrasi perubahan format id_laporan ke lap{N}-{DDMMYYYY}, penambahan status terlambat (is_terlambat & first_submitted_at), serta pembeda evidence_type
module.exports = {
  async up(queryInterface, Sequelize) {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // =====================================================
      // STEP A: Tambah kolom baru pada tabel laporan bila belum ada
      // =====================================================
      const laporanInfo = await queryInterface.describeTable('laporan', { transaction });

      if (!laporanInfo.keterangan_tindakan) {
        await queryInterface.addColumn(
          'laporan',
          'keterangan_tindakan',
          {
            type: Sequelize.TEXT,
            allowNull: true
          },
          { transaction }
        );
      }

      if (!laporanInfo.bukti_tindakan) {
        await queryInterface.addColumn(
          'laporan',
          'bukti_tindakan',
          {
            type: Sequelize.TEXT,
            allowNull: true
          },
          { transaction }
        );
      }

      if (!laporanInfo.is_terlambat) {
        await queryInterface.addColumn(
          'laporan',
          'is_terlambat',
          {
            type: Sequelize.BOOLEAN,
            allowNull: false,
            defaultValue: false
          },
          { transaction }
        );
      }

      if (!laporanInfo.first_submitted_at) {
        await queryInterface.addColumn(
          'laporan',
          'first_submitted_at',
          {
            type: Sequelize.DATE,
            allowNull: true
          },
          { transaction }
        );
      }

      // =====================================================
      // STEP B: Tambah & backfill evidence_type pada tabel evidence
      // =====================================================
      const evidenceInfo = await queryInterface.describeTable('evidence', { transaction });

      if (!evidenceInfo.evidence_type) {
        await queryInterface.addColumn(
          'evidence',
          'evidence_type',
          {
            type: Sequelize.STRING(20),
            allowNull: true
          },
          { transaction }
        );
      }

      await queryInterface.sequelize.query(
        `UPDATE evidence
         SET evidence_type = 'TINDAKAN'
         WHERE id_detail_tindakan IS NOT NULL
           AND (evidence_type IS NULL OR evidence_type = '');`,
        { transaction }
      );

      await queryInterface.sequelize.query(
        `UPDATE evidence e
         SET evidence_type = CASE
           WHEN e.uploaded_by = l.id_nik_pelapor THEN 'LAPORAN'
           ELSE 'TINDAKAN'
         END
         FROM laporan l
         WHERE e.id_laporan = l.id_laporan
           AND (e.evidence_type IS NULL OR e.evidence_type = '');`,
        { transaction }
      );

      // =====================================================
      // STEP C: Ubah tipe id_laporan dari UUID ke VARCHAR(50) & normalisasi format lap{N}-{DDMMYYYY}
      // =====================================================
      const [colTypeRows] = await queryInterface.sequelize.query(
        `SELECT data_type
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'laporan'
           AND column_name = 'id_laporan';`,
        { transaction }
      );

      const currentDataType = (colTypeRows[0]?.data_type || '').toLowerCase();

      if (currentDataType === 'uuid') {
        // 1. Lepaskan 5 FK constraint yang merujuk laporan(id_laporan)
        await queryInterface.sequelize.query(
          'ALTER TABLE detail_tindakan DROP CONSTRAINT IF EXISTS detail_tindakan_id_laporan_fkey;',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE evidence DROP CONSTRAINT IF EXISTS evidence_id_laporan_fkey;',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE laporan_history DROP CONSTRAINT IF EXISTS laporan_history_id_laporan_fkey;',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE laporan_pic DROP CONSTRAINT IF EXISTS laporan_pic_id_laporan_fkey;',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_id_laporan_fkey;',
          { transaction }
        );

        // 2. Ubah tipe kolom id_laporan menjadi VARCHAR(50) dan hapus default gen_random_uuid()
        await queryInterface.sequelize.query(
          'ALTER TABLE laporan ALTER COLUMN id_laporan DROP DEFAULT;',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE laporan ALTER COLUMN id_laporan TYPE VARCHAR(50) USING id_laporan::varchar(50);',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE detail_tindakan ALTER COLUMN id_laporan TYPE VARCHAR(50) USING id_laporan::varchar(50);',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE evidence ALTER COLUMN id_laporan TYPE VARCHAR(50) USING id_laporan::varchar(50);',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE laporan_history ALTER COLUMN id_laporan TYPE VARCHAR(50) USING id_laporan::varchar(50);',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE laporan_pic ALTER COLUMN id_laporan TYPE VARCHAR(50) USING id_laporan::varchar(50);',
          { transaction }
        );
        await queryInterface.sequelize.query(
          'ALTER TABLE notifications ALTER COLUMN id_laporan TYPE VARCHAR(50) USING id_laporan::varchar(50);',
          { transaction }
        );

        // 3. Normalisasi seluruh id_laporan dan nomor_laporan menjadi lap{N}-{DDMMYYYY}
        const rows = await queryInterface.sequelize.query(
          `SELECT id_laporan, nomor_laporan, created_at
           FROM laporan
           ORDER BY created_at ASC;`,
          { type: Sequelize.QueryTypes.SELECT, transaction }
        );

        const usedIds = new Set();
        let fallbackSeq = 1;

        for (const row of rows) {
          const oldId = row.id_laporan;
          const rawNomor = (row.nomor_laporan || '').trim();
          const match = rawNomor.match(/^lap0*(\d+)-(\d{8})$/i);

          let seqNum;
          let datePart;

          if (match) {
            seqNum = parseInt(match[1], 10);
            datePart = match[2];
          } else {
            seqNum = fallbackSeq;
            const createdDate = row.created_at ? new Date(row.created_at) : new Date();
            const jakarta = new Date(createdDate.getTime() + 7 * 60 * 60 * 1000);
            const dd = String(jakarta.getUTCDate()).padStart(2, '0');
            const mm = String(jakarta.getUTCMonth() + 1).padStart(2, '0');
            const yyyy = jakarta.getUTCFullYear();
            datePart = `${dd}${mm}${yyyy}`;
          }

          let candidate = `lap${seqNum}-${datePart}`;
          while (usedIds.has(candidate)) {
            seqNum++;
            candidate = `lap${seqNum}-${datePart}`;
          }
          usedIds.add(candidate);
          if (seqNum >= fallbackSeq) {
            fallbackSeq = seqNum + 1;
          }

          await queryInterface.sequelize.query(
            `UPDATE laporan
             SET id_laporan = :newId, nomor_laporan = :newId
             WHERE id_laporan = :oldId;`,
            { replacements: { newId: candidate, oldId }, transaction }
          );
          await queryInterface.sequelize.query(
            `UPDATE detail_tindakan SET id_laporan = :newId WHERE id_laporan = :oldId;`,
            { replacements: { newId: candidate, oldId }, transaction }
          );
          await queryInterface.sequelize.query(
            `UPDATE evidence SET id_laporan = :newId WHERE id_laporan = :oldId;`,
            { replacements: { newId: candidate, oldId }, transaction }
          );
          await queryInterface.sequelize.query(
            `UPDATE laporan_history SET id_laporan = :newId WHERE id_laporan = :oldId;`,
            { replacements: { newId: candidate, oldId }, transaction }
          );
          await queryInterface.sequelize.query(
            `UPDATE laporan_pic SET id_laporan = :newId WHERE id_laporan = :oldId;`,
            { replacements: { newId: candidate, oldId }, transaction }
          );
          await queryInterface.sequelize.query(
            `UPDATE notifications SET id_laporan = :newId WHERE id_laporan = :oldId;`,
            { replacements: { newId: candidate, oldId }, transaction }
          );
        }

        // 4. Pasang kembali 5 FK constraint dengan ON UPDATE CASCADE
        await queryInterface.sequelize.query(
          `ALTER TABLE detail_tindakan
           ADD CONSTRAINT detail_tindakan_id_laporan_fkey
           FOREIGN KEY (id_laporan) REFERENCES laporan(id_laporan)
           ON UPDATE CASCADE ON DELETE CASCADE;`,
          { transaction }
        );
        await queryInterface.sequelize.query(
          `ALTER TABLE evidence
           ADD CONSTRAINT evidence_id_laporan_fkey
           FOREIGN KEY (id_laporan) REFERENCES laporan(id_laporan)
           ON UPDATE CASCADE ON DELETE CASCADE;`,
          { transaction }
        );
        await queryInterface.sequelize.query(
          `ALTER TABLE laporan_history
           ADD CONSTRAINT laporan_history_id_laporan_fkey
           FOREIGN KEY (id_laporan) REFERENCES laporan(id_laporan)
           ON UPDATE CASCADE ON DELETE CASCADE;`,
          { transaction }
        );
        await queryInterface.sequelize.query(
          `ALTER TABLE laporan_pic
           ADD CONSTRAINT laporan_pic_id_laporan_fkey
           FOREIGN KEY (id_laporan) REFERENCES laporan(id_laporan)
           ON UPDATE CASCADE ON DELETE CASCADE;`,
          { transaction }
        );
        await queryInterface.sequelize.query(
          `ALTER TABLE notifications
           ADD CONSTRAINT notifications_id_laporan_fkey
           FOREIGN KEY (id_laporan) REFERENCES laporan(id_laporan)
           ON UPDATE CASCADE ON DELETE SET NULL;`,
          { transaction }
        );
      }

      // =====================================================
      // STEP D: Backfill first_submitted_at & is_terlambat pada laporan yang sudah disubmit
      // =====================================================
      const submittedReports = await queryInterface.sequelize.query(
        `SELECT id_laporan, deadline, approved_at, status
         FROM laporan
         WHERE first_submitted_at IS NULL
           AND status IN ('PENDING_APPROVAL', 'RETURNED', 'COMPLETED');`,
        { type: Sequelize.QueryTypes.SELECT, transaction }
      );

      for (const rep of submittedReports) {
        const pendingRows = await queryInterface.sequelize.query(
          `SELECT created_at
           FROM laporan_history
           WHERE id_laporan = :idLaporan
             AND activity_type = 'STATUS_CHANGED'
             AND new_value->>'status' = 'PENDING_APPROVAL'
           ORDER BY created_at ASC
           LIMIT 1;`,
          {
            replacements: { idLaporan: rep.id_laporan },
            type: Sequelize.QueryTypes.SELECT,
            transaction
          }
        );

        let submittedAt = pendingRows[0]?.created_at || null;

        if (!submittedAt) {
          const tindakRows = await queryInterface.sequelize.query(
            `SELECT created_at
             FROM laporan_history
             WHERE id_laporan = :idLaporan
               AND activity_type = 'UPDATE_TINDAK_LANJUT'
             ORDER BY created_at ASC
             LIMIT 1;`,
            {
              replacements: { idLaporan: rep.id_laporan },
              type: Sequelize.QueryTypes.SELECT,
              transaction
            }
          );
          submittedAt = tindakRows[0]?.created_at || null;
        }

        if (!submittedAt && rep.approved_at) {
          submittedAt = rep.approved_at;
        }

        if (submittedAt) {
          const subDate = new Date(submittedAt);
          const subWib = new Date(subDate.getTime() + 7 * 60 * 60 * 1000);
          const submitWibYmd = `${subWib.getUTCFullYear()}-${String(subWib.getUTCMonth() + 1).padStart(2, '0')}-${String(subWib.getUTCDate()).padStart(2, '0')}`;

          let deadlineYmd = null;
          if (typeof rep.deadline === 'string') {
            const m = rep.deadline.trim().match(/^(\d{4}-\d{2}-\d{2})/);
            if (m) deadlineYmd = m[1];
          }
          if (!deadlineYmd && rep.deadline) {
            const dObj = new Date(rep.deadline);
            if (!isNaN(dObj.getTime())) {
              deadlineYmd = dObj.toISOString().slice(0, 10);
            }
          }

          const isLate = Boolean(deadlineYmd && submitWibYmd > deadlineYmd);

          await queryInterface.sequelize.query(
            `UPDATE laporan
             SET first_submitted_at = :submittedAt,
                 is_terlambat = :isLate
             WHERE id_laporan = :idLaporan;`,
            {
              replacements: {
                submittedAt: subDate.toISOString(),
                isLate,
                idLaporan: rep.id_laporan
              },
              transaction
            }
          );
        }
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const evidenceInfo = await queryInterface.describeTable('evidence', { transaction });
      if (evidenceInfo.evidence_type) {
        await queryInterface.removeColumn('evidence', 'evidence_type', { transaction });
      }

      const laporanInfo = await queryInterface.describeTable('laporan', { transaction });
      if (laporanInfo.first_submitted_at) {
        await queryInterface.removeColumn('laporan', 'first_submitted_at', { transaction });
      }
      if (laporanInfo.is_terlambat) {
        await queryInterface.removeColumn('laporan', 'is_terlambat', { transaction });
      }
      // Pertahankan tipe id_laporan agar data non-UUID yang sudah ada tidak rusak saat rollback
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};
