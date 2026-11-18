const net = require("net");

const clients = [];
const gruplar = new Map();

const server = net.createServer((socket) => {
  console.log("Bir istemci bağlandı.");

  clients.push(socket);
  socket.kullaniciAdi = null;
  socket.setEncoding("utf8");
  let tampon = "";

  socket.on("data", (data) => {
  tampon += data;

  while (tampon.includes("\n")) {
    const index = tampon.indexOf("\n");
    const mesaj = tampon.slice(0, index).trim();

    tampon = tampon.slice(index + 1);

    if (!mesaj) continue;

    // Kullanıcı sisteme katılıyor
    if (mesaj.startsWith("JOIN|")) {
  const ad = mesaj.slice(5).trim();

  const isimKullaniliyor = clients.some(
    (client) => client !== socket && client.kullaniciAdi === ad
  );

  if (!ad || socket.kullaniciAdi !== null || isimKullaniliyor) {
    socket.write("Kullanıcı adı geçersiz veya kullanımda.\n");
    socket.end();
    continue;
  }

  socket.kullaniciAdi = ad;

  console.log(`${ad} sisteme katıldı.`);
  continue;
}

    // Grup oluşturma
if (mesaj.startsWith("/grup-olustur ")) {
  const grupAdi = mesaj.slice("/grup-olustur ".length).trim();

  if (gruplar.has(grupAdi)) {
    socket.write("Bu grup zaten var.\n");
  } else {
    gruplar.set(grupAdi, new Set([socket]));
    socket.write(`${grupAdi} grubu oluşturuldu.\n`);
  }

  continue;
}
// Gruba katılma
if (mesaj.startsWith("/grup-katil ")) {
  const grupAdi = mesaj.slice("/grup-katil ".length).trim();

  if (!gruplar.has(grupAdi)) {
    socket.write("Böyle bir grup bulunamadı.\n");
  } else {
    const uyeler = gruplar.get(grupAdi);

    if (uyeler.has(socket)) {
      socket.write("Zaten bu grubun üyesisin.\n");
    } else {
      uyeler.add(socket);
      socket.write(`${grupAdi} grubuna katıldın.\n`);
    }
  }

  continue;
}
// Gruba mesaj gönderme
if (mesaj.startsWith("/grup-mesaj ")) {
  const parcalar = mesaj.slice("/grup-mesaj ".length).split(" ");

  const grupAdi = parcalar[0];
  const icerik = parcalar.slice(1).join(" ");

  if (!gruplar.has(grupAdi)) {
    socket.write("Böyle bir grup bulunamadı.\n");
    continue;
  }

  const uyeler = gruplar.get(grupAdi);

  if (!uyeler.has(socket)) {
    socket.write("Bu grubun üyesi değilsin.\n");
    continue;
  }

  if (!icerik.trim()) {
    socket.write("Mesaj boş olamaz.\n");
    continue;
  }

  uyeler.forEach((uye) => {
    if (uye !== socket) {
      uye.write(`[${grupAdi}] ${socket.kullaniciAdi}: ${icerik}\n`);
    }
  });

  continue;
}
    // Özel mesaj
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

      continue;
    }

    // Herkese mesaj
    console.log(`${socket.kullaniciAdi}: ${mesaj}`);

    clients.forEach((client) => {
      if (client !== socket) {
        client.write(`${socket.kullaniciAdi}: ${mesaj}\n`);
      }
    });
  }
});

  socket.on("close", () => {
  // Client listesinden çıkar
  const index = clients.indexOf(socket);

  if (index !== -1) {
    clients.splice(index, 1);
  }

  // Kullanıcıyı üye olduğu gruplardan çıkar
  gruplar.forEach((uyeler, grupAdi) => {
    uyeler.delete(socket);

    // Grup boş kaldıysa grubu sil
    if (uyeler.size === 0) {
      gruplar.delete(grupAdi);
    }
  });

  console.log(`${socket.kullaniciAdi} bağlantıyı kapattı.`);
});
});

server.listen(3000, () => {
  console.log("TCP sunucusu 3000 portunda çalışıyor.");
});