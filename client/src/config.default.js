// Deployment configuration. In Docker/Sevalla this file is generated from environment variables (Task 29).
window.MOPE_CONFIG = {
  servers: [ // {name, host, region}; host is a bare hostname (the client appends the game port)
    { name: "Local 1", host: location.hostname || "localhost", region: "USA-East" }
  ],
  gamePort: 7020, gameWssPort: 7021,
  masterHost: location.hostname || "localhost", masterPort: 7500, masterWssPort: 7501
};
