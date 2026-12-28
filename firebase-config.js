// Configuración de Kaishu. Completá estos datos siguiendo el README (sección "Configurar").
// Son datos públicos por diseño: lo que protege tus notas son las reglas de Firestore y el login.
// Mientras "apiKey" esté vacío, la app funciona en "modo local" (solo en este dispositivo).
self.KAISHU_CONFIG = {
  firebase: {
    apiKey: "AIzaSyDCQvBKAv5bdAq9KTFTsvzmH5-PACJ2IFI",
    authDomain: "kaishu-c9a4e.firebaseapp.com",
    projectId: "kaishu-c9a4e",
    storageBucket: "kaishu-c9a4e.firebasestorage.app",
    messagingSenderId: "106519659387",
    appId: "1:106519659387:web:b67eaa9819f7c995e7f3de"
  },
  // Firebase → Configuración del proyecto → Cloud Messaging → Certificados push web → par de claves
  vapidKey: "BCojSbNBiRcsexHq6XTSQu70RIyqP1qygczURkm0KpA7CDQM6CmCL_BmqqbaPMqp1AgqUu6oC-pxrraE2dyR1bY",
  // Google Cloud → APIs y servicios → Credenciales → ID de cliente OAuth (aplicación web)
  googleClientId: "106519659387-gid4msbuh4djc4msg6mat0o25b74rv46.apps.googleusercontent.com"
};
