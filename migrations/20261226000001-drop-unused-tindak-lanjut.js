'use strict';

// [MODIFIKASI] Hapus tabel master tindak_lanjut yang tidak terpakai oleh alur laporan maupun frontend
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE IF EXISTS "tindak_lanjut";');
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.createTable('tindak_lanjut', {
      id_tindak_lanjut: {
        type: Sequelize.STRING(20),
        allowNull: false,
        primaryKey: true
      },
      nama_tindak_lanjut: {
        type: Sequelize.STRING(150),
        allowNull: false,
        unique: true
      },
      deskripsi: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      is_active: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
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
      },
      deleted_at: {
        type: Sequelize.DATE,
        allowNull: true
      }
    });
  }
};
