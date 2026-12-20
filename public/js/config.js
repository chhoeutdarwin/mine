/* =====================================================================
   CONFIG — change these to match your server.js
   ===================================================================== */
const CONFIG = {
  checkinPath: '/checkin.html',
  loginPath:   '/login.html',
  pollSeconds: 10,                     // live refresh interval
  api: {
    login:      '/api/login',
    employees:  '/api/employees',
    attendance: '/api/attendance',
    scan:       '/api/attendance/scan',
    leave:      '/api/leaves',
    users:      '/api/users',
    office:     '/api/office',
    me:         '/api/me',
    password:   '/api/me/password',
    logout:     '/api/logout'
  }
};
