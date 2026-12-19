import { useEffect, useMemo, useRef, useState } from "react";
import Icone from "./Icone.jsx";
import { lerPlanilha, adivinharDoNome } from "./planilha.js";
import {
  listarRelatorios, criarRelatorio, atualizarRelatorio, apagarRelatorio,
  importarRelatorios, anexarArquivoRelatorio, baixarArquivoRelatorio, apagarArquivoRelatorio,
} from "./api.js";

const PARA_RESOLVER = ["Rascunho", "Pendente (ação nossa)", "A confirmar"];
const AGUARDANDO = ["Aguardando resposta"];
const ENCERRADOS_BEM = ["Autorizado / concluído", "Entregue", "Enviado"];
const ACEITOS = ".pdf,.doc,.docx,image/jpeg,image/png,image/heic";

export const TIPOS = [
  "Contestação de glosa",
  "Relatório técnico (justificativa)",
  "Relatório preventivo de códigos",
  "Relatório de urgência / encaminhamento",
  "Relatório para INSS / afastamento",
  "Relatório de sequelas",
  "Relatório de reembolso",
  "Orçamento",
  "Atestado",
  "Receita",
];

const cor = (s) =>
  PARA_RESOLVER.includes(s) ? "resolver" : AGUARDANDO.includes(s) ? "aguardando" : ENCERRADOS_BEM.includes(s) ? "ok" : "neutro";
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const dataBR = (d) => (d ? d.split("-").reverse().join("/") : "");
const hoje = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());

// "Ver" abre o PDF/foto; "compartilhar" abre o menu do iPhone (WhatsApp, Arquivos, imprimir).
export async function abrirArquivo(arquivo, compartilhar) {
  try {
    const blob = await baixarArquivoRelatorio(arquivo.id);
    const word = /\.(docx?|pptx)$/i.test(arquivo.nome); // o navegador não abre: vai para o app certo
    const file = new File([blob], arquivo.nome, { type: blob.type });
    if ((compartilhar || word) && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: arquivo.nome });
        return;
      } catch (e) {
        if (e?.name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (!compartilhar && !word && window.open(url, "_blank")) return;
    const link = document.createElement("a");
    link.href = url;
    link.download = arquivo.nome;
    link.click();
  } catch {
    alert("Não consegui abrir o arquivo agora. Tente de novo.");
  }
}

export function ArquivoRelatorio({ arquivo, aoApagar }) {
  return (
    <div className="rel-arquivo">
      <button type="button" className="rel-arquivo-nome" onClick={() => abrirArquivo(arquivo)}>
        <Icone nome="relatorios" tamanho={20} /> <span>{arquivo.nome}</span>
      </button>
      <button type="button" className="icone-btn" onClick={() => abrirArquivo(arquivo, true)} aria-label="Compartilhar ou salvar">
        <Icone nome="compartilhar" tamanho={20} />
      </button>
      {aoApagar && (
        <button type="button" className="icone-btn" onClick={aoApagar} aria-label="Apagar arquivo">
          <Icone nome="lixo" tamanho={20} />
        </button>
      )}
    </div>
  );
}

export default function Relatorios({ pedirBella }) {
  const [lista, setLista] = useState(null);
  const [situacoes, setSituacoes] = useState([]);
  const [filtro, setFiltro] = useState("resolver");
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(null);
  const [novo, setNovo] = useState(false);
  const [ocupado, setOcupado] = useState("");
  const [erro, setErro] = useState("");
  const arquivosRef = useRef(null);
  const planilhaRef = useRef(null);

  async function recarregar() {
    try {
      const d = await listarRelatorios();
      setLista(d.relatorios);
      setSituacoes(d.situacoes);
      setErro("");
    } catch {
      setErro("Não consegui carregar os relatórios. Confira a internet.");
    }
  }
  useEffect(() => { recarregar(); }, []);

  const todos = lista || [];
  const conta = (g) => todos.filter((r) => g.includes(r.situacao)).length;
  const visiveis = useMemo(() => {
    const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
    return todos.filter((r) => {
      // Quem busca pelo nome quer achar em qualquer situação.
      if (!palavras.length && filtro === "resolver" && !PARA_RESOLVER.includes(r.situacao)) return false;
      if (!palavras.length && filtro === "aguardando" && !AGUARDANDO.includes(r.situacao)) return false;
      const t = semAcento([r.paciente, r.convenio, r.tipo, r.assunto, r.situacao].join(" "));
      return palavras.every((p) => t.includes(p));
    });
  }, [lista, busca, filtro]);

  async function guardarArquivos(e) {
    const arquivos = [...(e.target.files || [])];
    e.target.value = "";
    if (!arquivos.length) return;
    setNovo(false);
    const falhas = [];
    let ultimo = null;
    for (let i = 0; i < arquivos.length; i++) {
      setOcupado(`Guardando ${i + 1} de ${arquivos.length}…`);
      let criado;
      try {
        const p = adivinharDoNome(arquivos[i].name);
        criado = await criarRelatorio({ ...p, data: p.data || hoje(), situacao: "Arquivado" });
        await anexarArquivoRelatorio(criado.id, arquivos[i]);
        ultimo = criado.id;
      } catch {
        if (criado) await apagarRelatorio(criado.id).catch(() => {});
        falhas.push(arquivos[i].name);
      }
    }
    setOcupado("");
    await recarregar();
    setFiltro("todos");
    if (arquivos.length === 1 && ultimo) setAberto(ultimo); // confere o nome na hora
    if (falhas.length) alert(`Não consegui guardar:\n${falhas.join("\n")}\n\nAceito PDF, Word e foto, de até 25 MB.`);
  }

  async function importar(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    const linhas = lerPlanilha(await arquivo.text());
    if (!linhas.length) {
      alert("Não achei a coluna “Paciente” nesse arquivo. No Google Planilhas, use Arquivo → Fazer download → CSV.");
      return;
    }
    if (!confirm(`Encontrei ${linhas.length} relatórios na planilha. Trazer para a Bella?`)) return;
    setOcupado("Importando…");
    try {
      const { importados, repetidos } = await importarRelatorios(linhas);
      setNovo(false);
      await recarregar();
      alert(`${importados} relatórios importados.${repetidos ? ` ${repetidos} já estavam aqui.` : ""}`);
    } catch {
      alert("Não consegui importar agora. Nada foi salvo; tente de novo.");
    } finally {
      setOcupado("");
    }
  }

  const selecionado = todos.find((r) => r.id === aberto);

  return (
    <div className="painel-rel">
      <div className="rel-topo">
        <h1>Relatórios</h1>
        <button type="button" className="btn-principal compacto" onClick={() => setNovo(true)}>Novo</button>
      </div>
      <label className="rel-busca">
        <Icone nome="busca" tamanho={20} />
        <input type="search" placeholder="Buscar paciente ou convênio" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </label>
      <div className="rel-filtros">
        {[["resolver", "Para resolver", conta(PARA_RESOLVER)], ["aguardando", "Aguardando", conta(AGUARDANDO)], ["todos", "Todos", todos.length]].map(([id, nome, n]) => (
          <button key={id} type="button" className={filtro === id && !busca ? "sel" : ""} onClick={() => { setFiltro(id); setBusca(""); }}>
            {nome} <b>{n}</b>
          </button>
        ))}
      </div>
      {ocupado && <p className="rel-aviso">{ocupado}</p>}
      {erro && <p className="rel-aviso erro">{erro} <button type="button" onClick={recarregar}>Tentar de novo</button></p>}

      <div className="rel-lista">
        {lista && !visiveis.length && (
          <div className="rel-vazio">
            {busca ? <p>Nada encontrado para “{busca}”.</p>
              : todos.length ? <p>{filtro === "resolver" ? "Nada para resolver agora." : "Nenhum relatório aguardando resposta."}</p>
              : <>
                  <p>Aqui ficam os seus relatórios, com a situação de cada um e os arquivos.</p>
                  <button type="button" className="btn-principal" onClick={() => setNovo(true)}>Começar</button>
                </>}
          </div>
        )}
        {visiveis.map((r) => (
          <button key={r.id} type="button" className="rel-item" onClick={() => setAberto(r.id)}>
            <span className="rel-item-corpo">
              <span className="rel-item-linha"><strong>{r.paciente}</strong><small>{dataBR(r.data)}</small></span>
              <span className="rel-item-sub">{[r.tipo, r.convenio].filter(Boolean).join(" · ") || r.assunto}</span>
              <span className="rel-item-linha">
                <span className={"situacao " + cor(r.situacao)}>{r.situacao}</span>
                {r.arquivos.length > 0 && <small>{r.arquivos.length} {r.arquivos.length === 1 ? "arquivo" : "arquivos"}</small>}
              </span>
              {r.proximo_passo && PARA_RESOLVER.includes(r.situacao) && <span className="rel-item-passo">{r.proximo_passo}</span>}
            </span>
          </button>
        ))}
      </div>

      {novo && (
        <div className="modal-fundo" onClick={() => !ocupado && setNovo(false)}>
          <div className="modal-backup rel-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-topo"><strong>Escrever com a Bella</strong><button className="fechar" onClick={() => setNovo(false)} aria-label="Fechar">✕</button></div>
            <div className="rel-tipos">
              {TIPOS.map((t) => (
                <button key={t} type="button" onClick={() => pedirBella(`Quero fazer um documento: ${t}. Paciente: `)}>{t}<Icone nome="seta" tamanho={18} /></button>
              ))}
            </div>
            <strong className="rel-sub">Guardar o que já existe</strong>
            <button type="button" className="btn-secundario" disabled={!!ocupado} onClick={() => arquivosRef.current?.click()}>{ocupado || "Guardar arquivos (PDF, Word, foto)"}</button>
            <button type="button" className="btn-secundario" disabled={!!ocupado} onClick={() => planilhaRef.current?.click()}>Importar planilha (CSV)</button>
          </div>
        </div>
      )}
      <input ref={arquivosRef} type="file" multiple accept={ACEITOS} hidden onChange={guardarArquivos} />
      <input ref={planilhaRef} type="file" accept=".csv,text/csv" hidden onChange={importar} />
      {selecionado && (
        <Detalhe key={selecionado.id} r={selecionado} situacoes={situacoes} recarregar={recarregar} fechar={() => setAberto(null)} pedirBella={pedirBella} />
      )}
    </div>
  );
}

function Detalhe({ r, situacoes, recarregar, fechar, pedirBella }) {
  const [f, setF] = useState(r);
  const [salvando, setSalvando] = useState(false);
  const ref = useRef(null);
  const campo = (c) => ({ value: f[c] || "", onChange: (e) => setF({ ...f, [c]: e.target.value }) });
  const CAMPOS = ["paciente", "data", "convenio", "tipo", "assunto", "situacao", "proximo_passo", "enviado_para"];
  const mudou = CAMPOS.some((c) => (f[c] || "") !== (r[c] || ""));

  async function acao(fn) {
    setSalvando(true);
    try {
      await fn();
      await recarregar();
      return true;
    } catch (e) {
      alert(e.message || "Não consegui salvar agora. Tente de novo.");
      return false;
    } finally {
      setSalvando(false);
    }
  }
  const salvar = async () => {
    if (await acao(() => atualizarRelatorio(r.id, Object.fromEntries(CAMPOS.map((c) => [c, f[c] || ""]))))) fechar();
  };
  const sair = () => { if (!mudou || confirm("Sair sem salvar as mudanças?")) fechar(); };
  const anexar = (e) => {
    const arquivos = [...(e.target.files || [])];
    e.target.value = "";
    if (arquivos.length) acao(async () => { for (const a of arquivos) await anexarArquivoRelatorio(r.id, a); });
  };

  return (
    <div className="modal-fundo" onClick={sair}>
      <div className="modal-backup rel-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo"><strong>{r.paciente}</strong><button className="fechar" onClick={sair} aria-label="Fechar">✕</button></div>

        <label className="campo">Situação
          <select {...campo("situacao")}>
            {[...new Set([r.situacao, ...situacoes])].map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="campo">Próximo passo<textarea rows={2} {...campo("proximo_passo")} /></label>

        <strong className="rel-sub">Arquivos</strong>
        {!r.arquivos.length && <p className="dica">{r.local_arquivo ? `Ainda não está na Bella. Na planilha: ${r.local_arquivo}.` : "Nenhum arquivo guardado."}</p>}
        {r.arquivos.map((a) => (
          <ArquivoRelatorio key={a.id} arquivo={a} aoApagar={() => confirm(`Apagar o arquivo “${a.nome}”?`) && acao(() => apagarArquivoRelatorio(a.id))} />
        ))}
        <button type="button" className="btn-secundario" disabled={salvando} onClick={() => ref.current?.click()}>Anexar arquivo</button>
        <input ref={ref} type="file" multiple accept={ACEITOS} hidden onChange={anexar} />

        <details>
          <summary>Dados do relatório</summary>
          <label className="campo">Paciente<input {...campo("paciente")} /></label>
          <label className="campo">Data<input type="date" {...campo("data")} /></label>
          <label className="campo">Convênio<input {...campo("convenio")} /></label>
          <label className="campo">Tipo
            <select {...campo("tipo")}>
              <option value="">—</option>
              {[...new Set([...(r.tipo ? [r.tipo] : []), ...TIPOS])].map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="campo">Assunto<input {...campo("assunto")} /></label>
          <label className="campo">Enviado para<input {...campo("enviado_para")} /></label>
        </details>

        <button type="button" className="btn-principal" disabled={!mudou || salvando} onClick={salvar}>{salvando ? "Aguarde…" : "Salvar"}</button>
        <div className="rel-rodape">
          <button type="button" onClick={() => pedirBella(`Corrige o relatório de ${r.paciente} (nº ${r.id}): `)}>Pedir correção à Bella</button>
          <button type="button" className="perigo" onClick={async () => {
            if (confirm(`Apagar o relatório de ${r.paciente} e os arquivos dele? Não dá para desfazer.`) && (await acao(() => apagarRelatorio(r.id)))) fechar();
          }}>Apagar</button>
        </div>
      </div>
    </div>
  );
}
