const net = require("net");
const readline = require("readline");
const kullaniciAdi = process.argv[2];

const client = net.createConnection(
  {
    host: "localhost",
    port: 3000,
  },
  () => {
    console.log("Sunucuya başarıyla bağlandım!");

    client.write(`JOIN|${kullaniciAdi}\n`);
    }
);

client.on("data", (data) => {
  console.log("Server'dan cevap:", data.toString());
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.on("line", (mesaj) => {
  client.write(mesaj + "\n");
});