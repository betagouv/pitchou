const defaults = {
  integration: { admin: 32650, instructeur: 32649 },
  e2e: { admin: 32647, instructeur: 32648 },
};

export function testServers(suite: keyof typeof defaults, env = process.env) {
  const prefix = `TEST_${suite.toUpperCase()}`;
  const admin = server(env, `${prefix}_ADMIN_PORT`, defaults[suite].admin);
  const instructeur = server(env, `${prefix}_PORT`, defaults[suite].instructeur);
  if (admin.port === instructeur.port) {
    throw new Error(`${prefix}_ADMIN_PORT and ${prefix}_PORT must be different`);
  }
  return { admin, instructeur };
}

function server(env: NodeJS.ProcessEnv, name: string, fallback: number) {
  const value = env[name] ?? String(fallback);
  if (!/^[1-9][0-9]{0,4}$/u.test(value) || Number(value) > 65535) {
    throw new Error(`${name} must be a port number between 1 and 65535`);
  }
  return { port: Number(value), origin: `http://127.0.0.1:${value}` };
}
