import { useEffect, useState } from "react";
import { apagarFatura, apagarGasto, listarFixas, listarGastos, mudarCategoriaGasto, salvarFixa } from "./api.js";
import { lerValor, real } from "./dinheiro.js";
import Icone from "./Icone.jsx";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (m) => `${MESES[Number(m.slice(5)) - 1]} de ${m.slice(0, 4)}`;
const andar = (m, n) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const dataBR = (d) => d.split("-").reverse().join("/");

/* ---------------- Contas que se repetem ---------------- */
export function ContasFixas({ aoMudar }) {
  const [fixas, setFixas] = useState(null);
  const [form, setForm] = useState(null);
  const [erro, setErro] = useState("");
  const carregar = () => listarFixas().then((l) => { setFixas(l); setErro(""); }).catch(() => setErro("Não consegui buscar as contas fixas."));
  useEffect(() => { carregar(); }, []);
  const ativas = (fixas || []).filter((f) => f.ativa);
  const mensais = ativas.filter((f) => !f.mes);
  const soma = mensais.reduce((s, f) => s + (f.valor || 0), 0);
  const variam = mensais.filter((f) => f.valor == null).length;

  return (
    <div className="fin-rolagem">
      <p className="dica">Cadastre uma vez. Todo mês a conta aparece sozinha, e a Bella avisa até você marcar como paga.</p>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {mensais.length > 0 && <div className="fin-total"><small>Por mês, com valor fixo</small><strong>{real(soma)}</strong>{variam > 0 && <small>Mais {variam} que {variam === 1 ? "muda" : "mudam"} de valor todo mês</small>}</div>}
      <button type="button" className="btn-nova-nota" onClick={() => setForm({})}>Nova conta fixa</button>
      {fixas && !fixas.length && <div className="vazio"><p>Nenhuma conta fixa ainda.</p><p className="dica">Pode falar tudo de uma vez na Conversa: "todo mês pago luz dia 10, escola dia 5, 1.800 reais, e o cartão dia 20".</p></div>}
      {(fixas || []).map((f) => (
        <button key={f.id} type="button" className="cofre-linha" onClick={() => setForm(f)}>
          <span className="fin-dia">{f.dia}<small>{f.mes ? MESES[f.mes - 1].slice(0, 3) : "todo mês"}</small></span>
          <span className="cofre-linha-texto"><strong>{f.titulo}</strong><small>{f.ativa ? (f.valor == null ? "Valor varia" : real(f.valor)) : "Encerrada"}</small></span>
          <Icone nome="seta" tamanho={18} />
        </button>
      ))}
      {form && <FormFixa fixa={form} fechar={() => setForm(null)} pronto={() => { setForm(null); carregar(); aoMudar(); }} />}
    </div>
  );
}

function FormFixa({ fixa, fechar, pronto }) {
  const [f, setF] = useState({ titulo: fixa.titulo || "", dia: fixa.dia || "", mes: fixa.mes || "", valor: fixa.valor != null ? String(fixa.valor).replace(".", ",") : "", lembrar_dias: fixa.lembrar_dias ?? 3, categoria: fixa.categoria || "" });
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const campo = (c) => ({ value: f[c], onChange: (e) => { const v = e.target.value; setF((x) => ({ ...x, [c]: v })); } });
  async function enviar(extra = {}) {
    const valor = lerValor(f.valor);
    if (Number.isNaN(valor)) return setErro("Não entendi o valor. Escreva assim: 189,90");
    setIndo(true);
    try {
      await salvarFixa({ id: fixa.id, titulo: f.titulo, dia: Number(f.dia), mes: f.mes ? Number(f.mes) : null, valor, lembrar_dias: Number(f.lembrar_dias), categoria: f.categoria.trim() || null, ...extra });
      pronto();
    } catch (e) {
      setErro(e.message);
      setIndo(false);
    }
  }
  return (
    <div className="modal-fundo" style={{ zIndex: 60 }} onClick={() => !indo && fechar()}>
      <form className="modal-backup rel-modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); enviar(); }}>
        <div className="modal-topo"><strong>{fixa.id ? "Mudar conta fixa" : "Nova conta fixa"}</strong><button type="button" className="fechar" onClick={fechar} aria-label="Fechar">✕</button></div>
        <label className="campo">Conta<input {...campo("titulo")} placeholder="Ex.: Luz, escola, cartão" required /></label>
        <div className="linha-conta">
          <label className="campo">Vence no dia<input type="number" inputMode="numeric" min="1" max="31" {...campo("dia")} required /></label>
          <label className="campo">Repete<select {...campo("mes")}><option value="">Todo mês</option>{MESES.map((m, i) => <option key={m} value={i + 1}>Todo ano, em {m}</option>)}</select></label>
        </div>
        <div className="linha-conta">
          <label className="campo">Valor<input inputMode="decimal" {...campo("valor")} placeholder="Vazio se muda" /></label>
          <label className="campo">Avisar<select {...campo("lembrar_dias")}>{[0, 1, 2, 3, 5, 7, 10, 15].map((d) => <option key={d} value={d}>{d ? `${d} dia${d > 1 ? "s" : ""} antes` : "No dia"}</option>)}</select></label>
        </div>
        {erro && <p className="erro" role="alert">{erro}</p>}
        <button type="submit" className="btn-principal" disabled={indo}>{indo ? "Salvando…" : "Salvar"}</button>
        {fixa.id && (fixa.ativa
          ? <button type="button" className="link-cofre perigo" disabled={indo} onClick={() => confirm(`Encerrar "${fixa.titulo}"? As contas em aberto daqui para a frente saem da lista. As pagas e as atrasadas ficam.`) && enviar({ ativa: false })}>Encerrar esta conta</button>
          : <button type="button" className="btn-secundario" disabled={indo} onClick={() => enviar({ ativa: true })}>Reativar</button>)}
      </form>
    </div>
  );
}

/* ---------------- Gastos ---------------- */
export function Gastos({ pedirBella }) {
  const [mes, setMes] = useState(() => new Intl.DateTimeFormat("en-CA").format(new Date()).slice(0, 7));
  const [d, setD] = useState(null);
  const [anterior, setAnterior] = useState(null);
  const [cat, setCat] = useState(null);
  const [item, setItem] = useState(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vale = true;
    Promise.all([listarGastos(mes), listarGastos(andar(mes, -1))])
      .then(([a, b]) => { if (vale) { setD(a); setAnterior(b); setErro(""); } })
      .catch(() => vale && setErro("Não consegui buscar os gastos."));
    return () => { vale = false; };
  }, [mes]);
  const recarregar = () => listarGastos(mes).then(setD);

  const maior = Math.max(1, ...(d?.categorias || []).map((c) => c.total));
  const faturas = (d?.faturas || []).filter((f) => f.vencimento.startsWith(mes));
  const itens = (d?.itens || []).filter((i) => !cat || i.categoria === cat);
  const diferenca = d && anterior?.itens.length ? d.total - anterior.total : null;

  return (
    <div className="fin-rolagem">
      <div className="fin-mes">
        <button type="button" className="icone-btn" aria-label="Mês anterior" onClick={() => { setMes(andar(mes, -1)); setCat(null); }}>‹</button>
        <strong>{nomeMes(mes)}</strong>
        <button type="button" className="icone-btn" aria-label="Próximo mês" onClick={() => { setMes(andar(mes, 1)); setCat(null); }}>›</button>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      <button type="button" className="btn-nova-nota" onClick={() => pedirBella("Leia esta fatura e guarde os gastos: ")}>Mandar uma fatura para a Bella ler</button>
      {d && !d.itens.length && <div className="vazio"><p>Nenhum gasto guardado neste mês.</p><p className="dica">Mande o PDF ou as fotos da fatura na Conversa. Compra no cartão aparece no mês em que a fatura vence.</p></div>}
      {d?.itens.length > 0 && (
        <>
          <div className="fin-total">
            <small>Total do mês</small><strong>{real(d.total)}</strong>
            {diferenca != null && <small>{diferenca === 0 ? "Igual ao mês anterior" : `${real(Math.abs(diferenca))} ${diferenca > 0 ? "a mais" : "a menos"} que em ${nomeMes(andar(mes, -1)).split(" ")[0]}`}</small>}
          </div>
          <div className="fin-barras" role="group" aria-label="Gastos por categoria. Toque para ver só uma.">
            {d.categorias.map((c) => (
              <button key={c.nome} type="button" aria-pressed={cat === c.nome} className={cat && cat !== c.nome ? "apagada" : ""} onClick={() => setCat(cat === c.nome ? null : c.nome)}>
                <span>{c.nome}</span><span className="fin-valor">{real(c.total)}</span>
                <span className="fin-trilho"><span style={{ width: `${Math.max(0, (c.total / maior) * 100)}%` }} /></span>
              </button>
            ))}
          </div>
          {faturas.map((f) => (
            <div key={f.id} className="cofre-linha">
              <span className="cofre-linha-texto"><strong>{f.cartao}</strong><small>Vence {dataBR(f.vencimento)}, {f.itens} lançamentos, {real(f.total)}</small></span>
              <button type="button" className="icone-btn" aria-label={`Apagar a fatura ${f.cartao}`} onClick={() => confirm("Apagar esta fatura e os gastos dela? A conta a pagar continua na lista.") && apagarFatura(f.id).then(recarregar).catch(() => setErro("Não consegui apagar."))}><Icone nome="lixo" tamanho={20} /></button>
            </div>
          ))}
          <h2 className="fin-titulo">{cat || "Todos os gastos"}, do maior para o menor</h2>
          {itens.map((g) => (
            <button key={g.id} type="button" className="cofre-linha" onClick={() => setItem(g)}>
              <span className="cofre-linha-texto"><strong>{g.descricao}</strong><small>{dataBR(g.data)} · {g.categoria}{g.parcela ? ` · parcela ${g.parcela}` : ""}</small></span>
              <span className="fin-valor">{real(g.valor)}</span>
            </button>
          ))}
        </>
      )}
      {item && (
        <div className="modal-fundo" style={{ zIndex: 60 }} onClick={() => setItem(null)}>
          <div className="modal-backup rel-modal" role="dialog" aria-label={item.descricao} onClick={(e) => e.stopPropagation()}>
            <div className="modal-topo"><strong>{item.descricao}</strong><button type="button" className="fechar" onClick={() => setItem(null)} aria-label="Fechar">✕</button></div>
            <p>{real(item.valor)} em {dataBR(item.data)}{item.cartao ? `, ${item.cartao}` : ""}</p>
            <label className="campo">Categoria
              <select value={item.categoria} onChange={(e) => mudarCategoriaGasto(item.id, e.target.value).then(() => { setItem(null); setCat(null); return recarregar(); }).catch(() => setErro("Não consegui mudar."))}>
                {d.categoriasPossiveis.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <button type="button" className="link-cofre perigo" onClick={() => confirm("Apagar este gasto?") && apagarGasto(item.id).then(() => { setItem(null); return recarregar(); }).catch(() => setErro("Não consegui apagar."))}>Apagar este gasto</button>
          </div>
        </div>
      )}
    </div>
  );
}
