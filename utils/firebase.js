// [MODIFIKASI] Kompatibilitas firebase-admin v14 (modular API) agar FCM push notification aktif
const { initializeApp, getApps, getApp, cert } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const serviceAccount = require('../serviceAccountKey.json');

const app = getApps().length
  ? getApp()
  : initializeApp({
      credential: cert(serviceAccount)
    });

module.exports = {
  app,
  getApp: () => app,
  messaging: () => getMessaging(app)
};
