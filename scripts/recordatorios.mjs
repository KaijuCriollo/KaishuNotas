// Manda las notificaciones push de las notas cuyo aviso ya llegó.
// Lo corre la tarea programada de GitHub (.github/workflows/recordatorios.yml).
import admin from 'firebase-admin';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.log('Falta el secreto FIREBASE_SERVICE_ACCOUNT: no hay nada para hacer.');
  process.exit(0);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
const db = admin.firestore();
const fcm = admin.messaging();
const APP_URL = (process.env.APP_URL || '').replace(/\/?$/, '/');
const ICON = APP_URL.length > 1 ? APP_URL + 'icons/icon-192.png' : undefined;

const now = Date.now();
const MAX_LATE = 6 * 3600e3; // avisos con más de 6 h de atraso se descartan sin mandar

const pad = (n) => String(n).padStart(2, '0');
function when(ms) {
  const d = new Date(ms + -3 * 3600e3); // hora de Argentina (UTC-3)
  return pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
}

let sent = 0;
const users = await db.collection('users').get();
for (const u of users.docs) {
  const due = await u.ref.collection('items').where('notifyAt', '<=', now).get();
  if (due.empty) continue;

  const devs = await u.ref.collection('devices').get();
  const tokens = devs.docs.map((d) => ({ id: d.id, token: d.data().token })).filter((d) => d.token);

  for (const doc of due.docs) {
    const it = doc.data();
    const target = it.notifyAt;
    const stillValid = !it.doneOn && it.due && now - target < MAX_LATE;

    if (stillValid && tokens.length) {
      const late = it.due < now;
      const res = await fcm.sendEachForMulticast({
        tokens: tokens.map((t) => t.token),
        webpush: {
          notification: {
            title: late ? 'Venció: ' + it.text : 'Recordatorio: ' + it.text,
            body: 'Fecha límite ' + when(it.due),
            icon: ICON,
            tag: doc.id,
            renotify: true
          },
          fcmOptions: APP_URL.length > 1 ? { link: APP_URL } : undefined
        }
      });
      sent += res.successCount;
      // Borra los dispositivos cuyo permiso ya no es válido
      await Promise.all(res.responses.map((r, i) => {
        const code = r.error?.code || '';
        if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) {
          return u.ref.collection('devices').doc(tokens[i].id).delete();
        }
        return null;
      }));
    }
    // Marca el aviso como resuelto para no repetirlo
    await doc.ref.update({ notifyAt: null, notifiedFor: target, notifiedAt: stillValid ? now : null });
  }
}
console.log('Notificaciones enviadas:', sent);
process.exit(0);
