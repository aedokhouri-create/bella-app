// Lê um arquivo .vcf (contatos exportados do iPhone/Mac/Android) e devolve
// uma lista de { nome, telefone } — um item para cada número de cada pessoa.

const ETIQUETAS = [
  ["iphone", "celular"],
  ["cell", "celular"],
  ["mobile", "celular"],
  ["work", "trabalho"],
  ["home", "casa"],
  ["main", "principal"],
];

// Desfaz os escapes do formato vCard (\, \; \n).
function limparTexto(t) {
  return t.replace(/\\n/gi, " ").replace(/\\([,;:\\])/g, "$1").replace(/\s+/g, " ").trim();
}

// Android antigo exporta nomes acentuados assim: "Jo=C3=A3o".
function decodificarQP(t) {
  const bytes = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3))) {
      bytes.push(parseInt(t.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(...new TextEncoder().encode(t[i]));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

export function parseVCF(texto) {
  // Linhas longas vêm quebradas, com a continuação começando por espaço.
  const inteiro = String(texto || "").replace(/(?:\r\n|\n|\r)[ \t]/g, "");
  const contatos = [];

  for (const bloco of inteiro.split(/BEGIN:VCARD/i).slice(1)) {
    let nome = "";
    let nomePartes = "";
    let empresa = "";
    const numeros = [];
    const etiquetas = {}; // "item1" -> etiqueta personalizada

    for (const linha of bloco.split(/\r\n|\n|\r/)) {
      // O iPhone grava "item1.TEL;..." quando o número tem etiqueta personalizada.
      const m = linha.match(/^(?:([\w-]+)\.)?([\w-]+)((?:;[^:]*)?):(.*)$/);
      if (!m) continue;
      const grupo = (m[1] || "").toLowerCase();
      const campo = m[2].toUpperCase();
      const params = m[3].toLowerCase();
      const valor = params.includes("quoted-printable") ? decodificarQP(m[4]) : m[4];

      if (campo === "FN" && !nome) nome = limparTexto(valor);
      else if (campo === "N" && !nomePartes) {
        const [sobrenome = "", primeiro = "", meio = ""] = valor.split(/(?<!\\);/);
        nomePartes = limparTexto([primeiro, meio, sobrenome].join(" "));
      } else if (campo === "ORG" && !empresa) empresa = limparTexto(valor.replace(/(?<!\\);/g, " "));
      else if (campo === "X-ABLABEL") etiquetas[grupo] = limparTexto(valor.replace(/^_\$!<|>!\$_$/g, ""));
      else if (campo === "TEL") {
        const telefone = valor.replace(/;ext=.*$/i, "").replace(/[^\d+]/g, "");
        if (/\d/.test(telefone)) numeros.push({ telefone, grupo, params });
      }
    }

    const nomeFinal = nome || nomePartes || empresa;
    if (!nomeFinal) continue;
    const vistos = new Set();
    const unicos = numeros.filter(({ telefone }) => {
      const digitos = telefone.replace(/\D/g, "");
      if (vistos.has(digitos)) return false;
      vistos.add(digitos);
      return true;
    });
    unicos.forEach(({ telefone, grupo, params }, i) => {
      // Só diferencia o nome quando a pessoa tem mais de um número.
      const propria = etiquetas[grupo];
      const padrao = ETIQUETAS.find(([chave]) => (propria ? propria.toLowerCase() === chave : params.includes(chave)));
      const rotulo = padrao?.[1] || propria || `número ${i + 1}`;
      contatos.push({ nome: unicos.length > 1 ? `${nomeFinal} (${rotulo})` : nomeFinal, telefone });
    });
  }
  return contatos;
}
