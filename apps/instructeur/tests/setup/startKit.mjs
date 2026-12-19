import { once } from "node:events";

// The test server must bind its own loopback port, even when the shell uses socket activation.
delete process.env.SOCKET_PATH;
delete process.env.LISTEN_PID;
delete process.env.LISTEN_FDS;

const { server } = await import(`../../../${process.argv[2]}/build/index.js`);
if (!server.listening) await once(server, "listening");
const { address, port } = server.address();
process.send(`http://${address}:${port}`);
