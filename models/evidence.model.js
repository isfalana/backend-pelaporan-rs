
'use strict';

module.exports = (sequelize, DataTypes) => {
  const Evidence = sequelize.define('Evidence', {
    id_evidence: {
      type: DataTypes.UUID,
      allowNull: false,
      primaryKey: true,
      defaultValue: DataTypes.UUIDV4
    },
    // [MODIFIKASI] Selaras dengan id_laporan bertipe STRING(50)
    id_laporan: {
      type: DataTypes.STRING(50),
      allowNull: true
    },
    id_detail_tindakan: {
      type: DataTypes.UUID,
      allowNull: true
    },
    uploaded_by: {
      type: DataTypes.STRING(50),
      allowNull: false
    },
    original_name: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    stored_name: {
      type: DataTypes.STRING(255),
      allowNull: false,
      unique: true
    },
    file_path: {
      type: DataTypes.TEXT,
      allowNull: false
    },
    mime_type: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    file_size: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    // [MODIFIKASI] Pembeda bukti pelapor ('LAPORAN') vs bukti tindak lanjut PIC ('TINDAKAN')
    evidence_type: {
      type: DataTypes.STRING(20),
      allowNull: true
    },
    // [MODIFIKASI] Penanda putaran revisi saat bukti tindakan diunggah (0 = awal, >= 1 = revisi setelah ditolak)
    revision_round: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    }
  }, {
    tableName: 'evidence',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true
  });

  Evidence.associate = (models) => {
    Evidence.belongsTo(models.Laporan, {
      foreignKey: 'id_laporan',
      as: 'laporan'
    });

    Evidence.belongsTo(models.DetailTindakan, {
      foreignKey: 'id_detail_tindakan',
      as: 'detail_tindakan'
    });

    Evidence.belongsTo(models.Users, {
      foreignKey: 'uploaded_by',
      as: 'pengunggah'
    });
  };

  return Evidence;
};