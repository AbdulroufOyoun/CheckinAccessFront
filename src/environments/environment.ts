export const environment = {
  production: false,
  /**
   * null/80 = Herd `*.test` on port 80.
   * Set 8001 when using Octane (k6/start-octane.ps1). Avoid 8000 if XAMPP owns it.
   */
  apiPort: null as number | null,
  reverb: {
    key: 'checkinaccess-local-key',
    host: '127.0.0.1',
    port: 8081,
    scheme: 'http',
  },
};
