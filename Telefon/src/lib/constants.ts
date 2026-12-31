export const APP_CONFIG = {
  name: "TeknoReha",
  description: "Telefon Stok, Satış ve Cari Yönetim Sistemi",
  appUrl: process.env.NEXT_PUBLIC_APP_URL || "https://app.teknoreha.com",
  whatsappNumber: "",
  whatsappCleanNumber: "",
  authCookieName: "telefon_auth_token",
  jwtSecret: process.env.JWT_SECRET || "telefon-ticaret-super-secret-jwt-key-2026-secure",
};
