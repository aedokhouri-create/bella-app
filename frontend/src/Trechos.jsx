// Copiar e colar sem precisar selecionar o texto com o dedo.
import { useState } from "react";
import Icone from "./Icone.jsx";

const ABREVIA = /(?:^|\s)(?:Dr|Dra|Sr|Sra|Prof|Profa|art|nº|n|pág|av|R|ex|etc|tel)\.$/i;

// Divide em partes: cada linha é uma; parágrafo comprido é dividido por frase.
// "sep" guarda o que havia antes da parte, para juntar de volta igual ao original.
export function dividir(texto) {
  const partes = [];
  let sep = "";
  for (const linha of (texto || "").replace(/\r/g, "").split("\n")) {
    if (!linha.trim()) {
      sep = "\n\n";
      continue;
    }
    const antes = partes.length ? sep || "\n" : "";
    sep = "";
    const frases = [];
    if (linha.length > 220) {
      let atual = "";
      for (const palavra of linha.trim().split(/\s+/)) {
        const nova = atual.length > 60 && /[.!?]["”)]?$/.test(atual) && !ABREVIA.test(atual) && /^["“(]?[A-ZÀ-Ú0-9]/.test(palavra);
        if (nova) {
          frases.push(atual);
          atual = palavra;
        } else atual = atual ? `${atual} ${palavra}` : palavra;
      }
      frases.push(atual);
    } else frases.push(linha.trim());
    frases.forEach((t, i) => partes.push({ texto: t, sep: i ? " " : antes }));
  }
  return partes;
}

// Junta só as escolhidas. Se pulou um pedaço com quebra de linha, mantém a quebra.
export function juntar(partes, escolhidas) {
  let saida = "";
  let sep = "";
  partes.forEach((p, i) => {
    if (p.sep.length > sep.length || (p.sep.includes("\n") && !sep.includes("\n"))) sep = p.sep;
    if (!escolhidas.has(i)) return;
    saida += (saida ? sep || " " : "") + p.texto;
    sep = "";
  });
  return saida;
}

export async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    alert("O aparelho não deixou copiar. Toque e segure no texto.");
    return false;
  }
}

export function BotaoCopiar({ texto, className = "btn-ouvir", rotulo = "Copiar" }) {
  const [feito, setFeito] = useState(false);
  return (
    <button type="button" className={className} onClick={async () => {
      if (!(await copiar(texto))) return;
      setFeito(true);
      setTimeout(() => setFeito(false), 2000);
    }}>
      <Icone nome={feito ? "certo" : "copiar"} tamanho={16} /> <span role="status">{feito ? "Copiado" : rotulo}</span>
    </button>
  );
}

// Cola no lugar do cursor (ou no fim). O iPhone mostra um balão "Colar" para confirmar.
export function BotaoColar({ campo, valor, aoMudar, className = "btn-ouvir", soIcone }) {
  async function colar() {
    let novo;
    try {
      novo = await navigator.clipboard.readText();
    } catch {
      return alert("Não consegui colar. Se aparecer um balão escrito Colar, toque nele. Ou toque e segure no campo e escolha Colar.");
    }
    if (!novo) return alert("Não há nenhum texto copiado.");
    const el = campo.current;
    const a = el?.selectionStart ?? valor.length;
    const b = el?.selectionEnd ?? a;
    aoMudar(valor.slice(0, a) + novo + valor.slice(b));
    setTimeout(() => {
      el?.focus();
      el?.setSelectionRange(a + novo.length, a + novo.length);
    });
  }
  return (
    <button type="button" className={className} onClick={colar} aria-label="Colar o texto copiado" title="Colar">
      <Icone nome="colar" tamanho={soIcone ? 22 : 16} />{!soIcone && " Colar"}
    </button>
  );
}

// Lista as partes para tocar nas que interessam.
// blocos: [{ quem?, texto }]; tudo: a conversa inteira no mesmo formato (opcional).
export function EscolherPartes({ blocos, tudo, fechar, guardar }) {
  const [inteira, setInteira] = useState(false);
  const [escolhidas, setEscolhidas] = useState(() => new Set());
  const partes = (inteira ? tudo : blocos).flatMap((b) =>
    dividir(b.texto).map((p, i) => (i ? p : { ...p, sep: "\n\n", quem: inteira ? b.quem : null }))
  );
  const marcar = (i) => setEscolhidas((s) => {
    const n = new Set(s);
    if (!n.delete(i)) n.add(i);
    return n;
  });
  const todas = escolhidas.size === partes.length;
  const pronto = juntar(partes, escolhidas);
  return (
    <div className="modal-fundo" style={{ zIndex: 60 }} onClick={fechar}>
      <div className="modal-backup rel-modal partes" role="dialog" aria-label="Escolher partes" onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo"><strong>Toque nas partes que quer</strong><button type="button" className="fechar" onClick={fechar} aria-label="Fechar">✕</button></div>
        <div className="partes-opcoes">
          {tudo?.length > 1 && (
            <button type="button" className="link-cofre" onClick={() => { setInteira(!inteira); setEscolhidas(new Set()); }}>{inteira ? "Só esta mensagem" : "Ver a conversa toda"}</button>
          )}
          <button type="button" className="link-cofre" onClick={() => setEscolhidas(todas ? new Set() : new Set(partes.keys()))}>{todas ? "Desmarcar tudo" : "Marcar tudo"}</button>
        </div>
        <div className="partes-lista">
          {partes.map((p, i) => (
            <div key={i}>
              {p.quem && <small>{p.quem}</small>}
              <button type="button" role="checkbox" aria-checked={escolhidas.has(i)} className={escolhidas.has(i) ? "sel" : ""} onClick={() => marcar(i)}>
                <span className="partes-caixa">{escolhidas.has(i) && <Icone nome="certo" tamanho={16} />}</span>
                <span>{p.texto}</span>
              </button>
            </div>
          ))}
        </div>
        <div className="partes-acoes">
          {guardar && <button type="button" className="btn-secundario" disabled={!pronto} onClick={() => guardar(pronto)}>Guardar no cofre</button>}
          <button type="button" className="btn-principal" disabled={!pronto} onClick={async () => (await copiar(pronto)) && fechar()}>Copiar{escolhidas.size > 0 && ` (${escolhidas.size})`}</button>
        </div>
      </div>
    </div>
  );
}
