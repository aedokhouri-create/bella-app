// Prepara os anexos da conversa no próprio aparelho, antes de enviar.
const ler = (file) =>
  new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onerror = () => reject(new Error("leitura"));
    leitor.onload = () => resolve(leitor.result);
    leitor.readAsDataURL(file);
  });

function reduzir(img, maxLado, qualidade) {
  const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * escala);
  canvas.height = Math.round(img.height * escala);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // print com fundo transparente não pode virar preto
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", qualidade);
}

// Devolve { base64, mediaType, nome, mini }: "mini" é a miniatura que fica na conversa.
export async function prepararAnexo(file) {
  const dados = await ler(file);
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return { base64: dados.split(",")[1], mediaType: "application/pdf", nome: file.name, mini: null };
  }
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onerror = () => reject(new Error("foto"));
    i.onload = () => resolve(i);
    i.src = dados;
  });
  return {
    base64: reduzir(img, 1568, 0.82).split(",")[1],
    mediaType: "image/jpeg",
    nome: file.name,
    mini: reduzir(img, 320, 0.7),
  };
}

// Documento para o cofre: PDF vai inteiro; foto mantém letra miúda legível, mas sem pesar.
export async function prepararDocumento(file) {
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (pdf && file.size > 20 * 1024 * 1024) throw new Error("Esse PDF passa de 20 MB. Salve uma versão menor e tente de novo.");
  const dados = await ler(file);
  if (pdf) return { nomeOriginal: file.name, tipoMime: "application/pdf", base64: dados.split(",")[1] };
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onerror = () => reject(new Error("Não consegui ler essa foto. Tente tirar de novo ou mandar em PDF."));
    img.onload = resolve;
    img.src = dados;
  });
  return { nomeOriginal: `${file.name.replace(/\.\w+$/, "")}.jpg`, tipoMime: "image/jpeg", base64: reduzir(img, 2600, 0.88).split(",")[1] };
}
