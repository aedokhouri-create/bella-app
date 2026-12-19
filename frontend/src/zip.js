// Junta arquivos num .zip no próprio aparelho (sem comprimir: fotos e PDFs já são comprimidos).
const TABELA = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABELA[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// itens: [{ nome: "Pasta/arquivo.pdf", bytes: Uint8Array }]
export function criarZip(itens) {
  const agora = new Date();
  const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
  const dia = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  const partes = [];
  const indice = [];
  let posicao = 0;
  for (const { nome, bytes } of itens) {
    const n = new TextEncoder().encode(nome);
    const campos = [20, 0x800, 0, hora, dia]; // 0x800: nomes em UTF-8, para os acentos
    const cabecalho = (assinatura, antes, depois) => {
      const v = new DataView(new ArrayBuffer(assinatura === 0x04034b50 ? 30 : 46));
      let p = 0;
      const p16 = (x) => { v.setUint16(p, x, true); p += 2; };
      const p32 = (x) => { v.setUint32(p, x, true); p += 4; };
      p32(assinatura);
      antes.forEach(p16);
      campos.forEach(p16);
      p32(crc32(bytes)); p32(bytes.length); p32(bytes.length); p16(n.length);
      depois(p16, p32);
      return new Uint8Array(v.buffer);
    };
    partes.push(cabecalho(0x04034b50, [], (p16) => p16(0)), n, bytes);
    const inicio = posicao;
    indice.push(cabecalho(0x02014b50, [20], (p16, p32) => { p16(0); p16(0); p16(0); p16(0); p32(0); p32(inicio); }), n);
    posicao += 30 + n.length + bytes.length;
  }
  const tamanho = indice.reduce((s, x) => s + x.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true);
  fim.setUint16(8, itens.length, true);
  fim.setUint16(10, itens.length, true);
  fim.setUint32(12, tamanho, true);
  fim.setUint32(16, posicao, true);
  return new Blob([...partes, ...indice, new Uint8Array(fim.buffer)], { type: "application/zip" });
}
