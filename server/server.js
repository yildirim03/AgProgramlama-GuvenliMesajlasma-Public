const net = require("net");

const clients = [];

const server = net.createServer((socket) => {
  console.log("Bir istemci bağlandı.");

  clients.push(socket);
  socket.kullaniciAdi = null;

  socket.on("data", (data) => {
  const mesaj = data.toString().trim();

  // Kullanıcı kendisini tanıtıyor
  if (mesaj.startsWith("JOIN|")) {
    socket.kullaniciAdi = mesaj.slice(5).trim();
    console.log(`${socket.kullaniciAdi} sisteme katıldı.`);
    return;
  }

  // Özel mesaj kontrolü
  if (mesaj.startsWith("@")) {
    const [hedefAdi, ...kelimeler] = mesaj.slice(1).split(" ");
    const icerik = kelimeler.join(" ");

    const hedef = clients.find(
      (client) => client.kullaniciAdi === hedefAdi
    );

    if (hedef && icerik) {
      hedef.write(`[Özel] ${socket.kullaniciAdi}: ${icerik}\n`);
    } else {
      socket.write("Kullanıcı bulunamadı veya mesaj boş.\n");
    }

    return;
  }

  // Herkese mesaj gönderme
  console.log(`${socket.kullaniciAdi}: ${mesaj}`);

  clients.forEach((client) => {
    if (client !== socket) {
      client.write(`${socket.kullaniciAdi}: ${mesaj}\n`);
    }
  });
});

  socket.on("close", () => {
    const index = clients.indexOf(socket);

    if (index !== -1) {
      clients.splice(index, 1);
    }

    console.log("Bir istemci ayrıldı.");
  });
});

server.listen(3000, () => {
  console.log("TCP sunucusu 3000 portunda çalışıyor.");
});