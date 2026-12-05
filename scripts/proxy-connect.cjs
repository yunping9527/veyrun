// One process per guest connection, launched by QEMU's guestfwd.
const net=require('node:net');
const port=Number(process.argv[2]);
if(!Number.isInteger(port)||port<1||port>65535)process.exit(1);
const peer=net.connect(port,'127.0.0.1');
peer.on('error',()=>process.exit(1));process.stdin.on('error',()=>peer.destroy());
process.stdout.on('error',()=>peer.destroy());
process.stdin.pipe(peer);peer.pipe(process.stdout);
peer.once('close',()=>process.exit());
