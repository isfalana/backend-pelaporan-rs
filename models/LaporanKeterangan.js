'use strict';

// [MODIFIKASI] Model keterangan tindak lanjut per-user (PIC/Admin) pada satu laporan agar tidak saling menimpa
module.exports = (sequelize, DataTypes) => {
  const LaporanKeterangan = sequelize.define('LaporanKeterangan', {
    id_keterangan: {
      type: DataTypes.UUID,
      allowNull: false,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4
    },
    id_laporan: {
      type: DataTypes.STRING(50),
      allowNull: false
    },
    id_nik: {
      type: DataTypes.STRING(50),
      allowNull: false
    },
    keterangan: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: ''
    }
  }, {
    tableName: 'laporan_keterangan',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    underscored: true
  });

  LaporanKeterangan.associate = (models) => {
    LaporanKeterangan.belongsTo(models.Laporan, {
      foreignKey: 'id_laporan',
      as: 'laporan'
    });

    LaporanKeterangan.belongsTo(models.Users, {
      foreignKey: 'id_nik',
      as: 'user'
    });
  };

  return LaporanKeterangan;
};
