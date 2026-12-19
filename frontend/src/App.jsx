import { flushSync } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { CHAVE_VOZ_ESCOLHIDA, cumprimentar, falar, liberarSom, pararFala, vozEscolhida } from "./voz.js";
import Conversa from "./Conversa.jsx";
import { APP_NAME } from "./config.js";
import { visualDoDia } from "./visual.js";
import BellaViva from "./BellaViva.jsx";
import {
  listarTarefas,
  atualizarTarefa,
  apagarTarefa,
  listarContatos,
  criarContato,
  importarContatos,
  apagarContato,
  listarContas,
  criarConta,
  atualizarConta,
  apagarConta,
  backupInfo,
  listarMemorias,
  apagarMemoria,
  vozStatus,
  calendarioStatus,
  pushChavePublica,
  pushInscrever,
  pushTestar,
  listarModelos,
  listarCirurgias,
  listarCompromissos,
  listarContasJatai,
  apagarModelo,
} from "./api.js";
import { parseVCF } from "./vcf.js";
import Icone from "./Icone.jsx";
import FormTarefa from "./FormTarefa.jsx";
import Relatorios from "./Relatorios.jsx";
import Cofre from "./Cofre.jsx";
import { ContasFixas, Gastos } from "./Financas.jsx";
import { lerValor, real } from "./dinheiro.js";

const CHAVE_TEMA = "bella_tema"; // "" (automático, segue o sistema) | "claro" | "escuro"

// O navegador exige a chave pública VAPID nesse formato (Uint8Array), não como string.
function chaveParaUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const base64Seguro = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const bruto = atob(base64Seguro);
  return Uint8Array.from([...bruto].map((c) => c.charCodeAt(0)));
}

// Pede permissão de notificação e inscreve este dispositivo no push do servidor.
// Retorna "ok", "negado" ou "indisponivel" (ex.: iPhone sem "Adicionar à Tela de Início").
async function ativarNotificacoesPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return "indisponivel";
  const permissao = await Notification.requestPermission();
  if (permissao !== "granted") return "negado";
  const { ativo, chave } = await pushChavePublica();
  if (!ativo || !chave) return "indisponivel";
  const registro = await navigator.serviceWorker.ready;
  let inscricao = await registro.pushManager.getSubscription();
  if (!inscricao) {
    inscricao = await registro.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: chaveParaUint8Array(chave),
    });
  }
  await pushInscrever(inscricao.toJSON());
  return "ok";
}

export default function App() {
  const [aba, setAba] = useState(() => (new URLSearchParams(location.search).get("aba") === "tarefas" ? "tarefas" : "conversa")); // conversa | tarefas | relatorios | contatos | cofre
  const [estadoBella, setEstadoBella] = useState("inicio"); // inicio | quieta | ouvindo | pensando | falando
  const [menuAberto, setMenuAberto] = useState(false);
  const [pedido, setPedido] = useState(null); // texto começado em outra aba para a Bella
  const [tarefas, setTarefas] = useState([]);
  const [contas, setContas] = useState([]);
  const [ttsOn, setTtsOn] = useState(true);
  const [backupAberto, setBackupAberto] = useState(false);
  const [vozAberto, setVozAberto] = useState(false);
  const [memoriaAberta, setMemoriaAberta] = useState(false);
  const [sobreAberto, setSobreAberto] = useState(false);
  const [tema, setTema] = useState(() => localStorage.getItem(CHAVE_TEMA) || "");

  useEffect(() => {
    function atualizar() {
      if (document.visibilityState !== "visible") return;
      recarregarTarefas();
      recarregarContas();
    }
    atualizar();
    // Ao voltar para o app, busca o que mudou em outro aparelho ou pelo Claude.
    document.addEventListener("visibilitychange", atualizar);
    return () => document.removeEventListener("visibilitychange", atualizar);
  }, []);

  useEffect(() => {
    if (tema) document.documentElement.dataset.tema = tema;
    else delete document.documentElement.dataset.tema;
  }, [tema]);

  function alternarTema() {
    // automático -> escuro -> claro -> automático
    const proximo = tema === "" ? "escuro" : tema === "escuro" ? "claro" : "";
    setTema(proximo);
    if (proximo) localStorage.setItem(CHAVE_TEMA, proximo);
    else localStorage.removeItem(CHAVE_TEMA);
  }

  async function recarregarTarefas() {
    try {
      setTarefas(await listarTarefas());
    } catch {
      /* offline: mantém o que tiver */
    }
  }

  async function recarregarContas() {
    try {
      setContas(await listarContas());
    } catch {
      /* offline: mantém o que tiver */
    }
  }

  const pendentes = tarefas.filter((t) => t.status !== "concluida").length;
  const contasPendentes = contas.filter((c) => c.status !== "pago").length;

  return (
    <div className={"app" + (aba === "conversa" && estadoBella === "inicio" ? " na-capa" : "") + (aba === "conversa" && estadoBella === "falando" ? " com-presenca" : "")}>
      <header className="topo">
        <button
          type="button"
          className="marca"
          aria-label={estadoBella === "falando" ? "Parar a Bella" : "Ouvir a Bella"}
          onClick={() => {
            if (estadoBella === "falando") return pararFala();
            flushSync(() => setAba("conversa")); // o vídeo precisa estar na tela ainda dentro do toque
            cumprimentar();
          }}
        >
          <img className={"bolha-foto " + estadoBella} src={visualDoDia().rosto} alt="" />
          <strong>{APP_NAME}</strong>
        </button>
        {aba === "conversa" && estadoBella !== "inicio" && (
          <div className={"presenca" + (estadoBella === "falando" ? " aberta" : "")} aria-hidden="true">
            <BellaViva visual={visualDoDia()} falando={estadoBella === "falando"} />
          </div>
        )}
        <div className="topo-acoes">
          <button
            className="icone-btn"
            onClick={() => {
              // Sempre interrompe uma fala em andamento na hora, além de alternar
              // se as próximas respostas devem falar sozinhas ou não.
              pararFala();
              if (!ttsOn) liberarSom();
              setTtsOn((v) => !v);
            }}
            aria-label={ttsOn ? "Desligar a voz da Bella" : "Ligar a voz da Bella"}
          >
            <Icone nome={ttsOn ? "som" : "mudo"} />
          </button>
          <button className="icone-btn" onClick={() => setMenuAberto(true)} aria-label="Abrir menu">
            <Icone nome="menu" />
          </button>
        </div>
      </header>

      {menuAberto && (
        <div className="menu-fundo" onClick={() => setMenuAberto(false)}>
          <div className="menu-topo">
            <button onClick={() => setMemoriaAberta(true)}>O que a Bella sabe e modelos</button>
            <button onClick={() => setVozAberto(true)}>Escolher a voz</button>
            <button onClick={() => setBackupAberto(true)}>Backup, calendário e avisos</button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                alternarTema();
              }}
            >
              Tema: {tema === "escuro" ? "escuro" : tema === "claro" ? "claro" : "automático"}
            </button>
            <button onClick={() => setSobreAberto(true)}>Sobre e ajuda</button>
          </div>
        </div>
      )}

      <main className="conteudo">
        {/* Fica montada mesmo em outra aba: um relatório demora, e a resposta não pode se perder. */}
        <div className="aba-conversa" hidden={aba !== "conversa"}>
          <Conversa
            ttsOn={ttsOn}
            aoMudarEstado={setEstadoBella}
            aposCriarTarefa={recarregarTarefas}
            aposCriarConta={recarregarContas}
            pedido={pedido}
            irPara={setAba}
            tarefas={tarefas}
            contas={contas}
            concluir={async (t) => {
              await atualizarTarefa(t.id, { status: "concluida" }).catch(() => alert("Não consegui marcar agora. Tente de novo."));
              recarregarTarefas();
            }}
          />
        </div>
        {aba === "relatorios" && (
          <Relatorios
            pedirBella={(texto) => {
              setPedido({ texto });
              setAba("conversa");
            }}
          />
        )}
        {aba === "tarefas" && (
          <Agenda
            tarefas={tarefas}
            recarregarTarefas={recarregarTarefas}
            setTarefas={setTarefas}
            contas={contas}
            recarregarContas={recarregarContas}
            setContas={setContas}
            pedirBella={(texto) => {
              setPedido({ texto });
              setAba("conversa");
            }}
          />
        )}
        {aba === "cofre" && <Cofre />}
        {aba === "contatos" && <Contatos />}
      </main>

      {backupAberto && (
        <PainelBackup
          fechar={() => setBackupAberto(false)}
          abrirSobre={() => {
            setBackupAberto(false);
            setSobreAberto(true);
          }}
        />
      )}
      {vozAberto && <PainelVoz fechar={() => setVozAberto(false)} />}
      {memoriaAberta && <PainelMemoria fechar={() => setMemoriaAberta(false)} />}
      {sobreAberto && <PainelSobre fechar={() => setSobreAberto(false)} />}

      <nav className="abas">
        {[
          ["conversa", "Conversa"],
          ["tarefas", "Agenda", pendentes + contasPendentes],
          ["relatorios", "Relatórios"],
          ["contatos", "Contatos"],
          ["cofre", "Cofre"],
        ].map(([id, nome, n]) => (
          <button key={id} className={aba === id ? "ativa" : ""} onClick={() => setAba(id)} aria-current={aba === id ? "page" : undefined}>
            <span className="aba-icone">
              <Icone nome={id === "tarefas" ? "agenda" : id} tamanho={24} />
              {n > 0 && <span className="badge">{n}</span>}
            </span>
            {nome}
          </button>
        ))}
      </nav>
    </div>
  );
}

/* ---------------- Tarefas ---------------- */
export function isoDe(d) {
  // Data do aparelho, não a de Londres: depois das 21h em Salvador elas são dias diferentes.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Exporta um item (tarefa ou conta) como arquivo .ics — ao tocar, o iPhone
// oferece "Adicionar ao Calendário" direto, sem precisar de conta/permissão externa.
function icsEscapar(txt) {
  return String(txt || "")
    .replace(/[\\;,]/g, (c) => "\\" + c)
    .replace(/\n/g, "\\n");
}

function gerarICS({ titulo, data, hora, descricao }) {
  const carimbo = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const uid = `bella-${data}-${Math.random().toString(36).slice(2)}@bella-app`;
  const dtStart = hora
    ? `DTSTART:${data.replace(/-/g, "")}T${hora.replace(":", "")}00`
    : `DTSTART;VALUE=DATE:${data.replace(/-/g, "")}`;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Bella//Agenda//PT",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${carimbo}`,
    dtStart,
    `SUMMARY:${icsEscapar(titulo)}`,
    descricao ? `DESCRIPTION:${icsEscapar(descricao)}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
}

function baixarICS({ titulo, data, hora, descricao }) {
  const conteudo = gerarICS({ titulo, data, hora, descricao });
  const blob = new Blob([conteudo], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${titulo.replace(/[^\w-]+/g, "_").slice(0, 40)}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Agenda({ tarefas, recarregarTarefas, setTarefas, contas, recarregarContas, setContas, pedirBella }) {
  const [sub, setSub] = useState("calendario"); // calendario | tarefas | contas
  const [financas, setFinancas] = useState("pagar"); // pagar | fixas | gastos
  const [form, setForm] = useState(null); // { tarefa } para editar, { data } para criar

  return (
    <div className="painel-tarefas">
      <div className="rel-topo">
        <h1>Agenda</h1>
        <button type="button" className="btn-principal compacto" onClick={() => setForm({ data: isoDe(new Date()) })}>Nova tarefa</button>
      </div>
      <AvisoLembretes />
      <div className="subabas">
        <button className={sub === "calendario" ? "sel" : ""} onClick={() => setSub("calendario")}>
          Calendário
        </button>
        <button className={sub === "tarefas" ? "sel" : ""} onClick={() => setSub("tarefas")}>
          Tarefas
        </button>
        <button className={sub === "contas" ? "sel" : ""} onClick={() => setSub("contas")}>
          Contas
        </button>
      </div>
      {sub === "calendario" && (
        <Calendario tarefas={tarefas} recarregar={recarregarTarefas} setTarefas={setTarefas} contas={contas} abrirForm={setForm} />
      )}
      {sub === "tarefas" && (
        <ListaTarefas tarefas={tarefas} recarregar={recarregarTarefas} setTarefas={setTarefas} abrirForm={setForm} />
      )}
      {sub === "contas" && (
        <>
          <div className="filtro">
            {[["pagar", "A pagar"], ["fixas", "Todo mês"], ["gastos", "Gastos"]].map(([id, nome]) => (
              <button key={id} type="button" className={financas === id ? "sel" : ""} onClick={() => setFinancas(id)}>{nome}</button>
            ))}
          </div>
          {financas === "pagar" && <ListaContas contas={contas} recarregar={recarregarContas} setContas={setContas} />}
          {financas === "fixas" && <ContasFixas aoMudar={recarregarContas} />}
          {financas === "gastos" && <Gastos pedirBella={pedirBella} />}
        </>
      )}
      {form && <FormTarefa {...form} fechar={() => setForm(null)} aoSalvar={recarregarTarefas} />}
    </div>
  );
}

// Sem a permissão de avisos, nenhum lembrete chega ao aparelho: mostra o botão até ligar.
function AvisoLembretes() {
  const [estado, setEstado] = useState(() => ("Notification" in window ? Notification.permission : "sem-suporte"));
  const [ocupado, setOcupado] = useState(false);
  if (estado === "granted") return null;
  if (estado === "sem-suporte") {
    // No iPhone, só o app instalado na Tela de Início recebe avisos.
    if (!/iPhone|iPad/.test(navigator.userAgent)) return null;
    return <p className="aviso-lembrete">Para receber lembretes, abra a Bella pelo ícone na Tela de Início.</p>;
  }
  if (estado === "denied") {
    return <p className="aviso-lembrete">Os lembretes estão bloqueados neste aparelho. Para liberar, abra os Ajustes do aparelho, depois Notificações, e escolha a Bella.</p>;
  }
  return (
    <div className="aviso-lembrete">
      <span>Este aparelho ainda não recebe lembretes.</span>
      <button
        type="button"
        disabled={ocupado}
        onClick={async () => {
          setOcupado(true);
          const r = await ativarNotificacoesPush().catch(() => "erro");
          setOcupado(false);
          if (r === "ok") setEstado("granted");
          else if (r === "negado") setEstado(Notification.permission);
          else alert("Não consegui ativar agora. Tente de novo em instantes.");
        }}
      >
        Ativar
      </button>
    </div>
  );
}

const ORDEM_GRUPOS_TAREFAS = ["Hoje", "Amanhã", "Esta semana", "Mais tarde", "Sem data"];

function ListaTarefas({ tarefas, recarregar, setTarefas, abrirForm }) {
  const [filtro, setFiltro] = useState("todas"); // hoje | todas
  const [mostrarAtrasadas, setMostrarAtrasadas] = useState(false);
  const [mostrarConcluidas, setMostrarConcluidas] = useState(false);

  async function alternar(t) {
    const novo = t.status === "concluida" ? "pendente" : "concluida";
    setTarefas((lista) => lista.map((x) => (x.id === t.id ? { ...x, status: novo } : x)));
    try {
      await atualizarTarefa(t.id, { status: novo });
    } finally {
      recarregar();
    }
  }
  async function adiar(t) {
    // Empurra para o dia seguinte (ou para amanhã, se não tinha data).
    const base = t.data ? new Date(t.data + "T12:00:00") : new Date();
    base.setDate(base.getDate() + 1);
    const novaData = isoDe(base);
    setTarefas((lista) => lista.map((x) => (x.id === t.id ? { ...x, data: novaData } : x)));
    try {
      await atualizarTarefa(t.id, { data: novaData });
    } finally {
      recarregar();
    }
  }
  async function remover(t) {
    if (!confirm(`Apagar "${t.titulo}"?`)) return;
    setTarefas((lista) => lista.filter((x) => x.id !== t.id));
    try {
      await apagarTarefa(t.id);
    } finally {
      recarregar();
    }
  }

  const hoje = isoDe(new Date());

  const amanhaDate = new Date(hoje + "T12:00:00");
  amanhaDate.setDate(amanhaDate.getDate() + 1);
  const amanha = isoDe(amanhaDate);
  const fimSemanaDate = new Date(hoje + "T12:00:00");
  fimSemanaDate.setDate(fimSemanaDate.getDate() + 7);
  const fimSemana = isoDe(fimSemanaDate);

  const pendentesHoje = tarefas.filter((t) => t.data === hoje && t.status !== "concluida").length;

  // Tarefas pendentes com data anterior a hoje viram "Atrasadas" (não só de meses
  // passados — uma tarefa de ontem também está atrasada), e tarefas já concluídas
  // com data passada viram "Concluídas": as duas ficam fora da lista principal (que
  // some poluída com coisa velha) mas continuam acessíveis, recolhidas.
  const atrasadas = tarefas.filter((t) => t.status !== "concluida" && t.data && t.data < hoje);
  const idsAtrasadas = new Set(atrasadas.map((t) => t.id));
  const restantes = tarefas.filter((t) => !idsAtrasadas.has(t.id));

  const concluidas = restantes.filter((t) => t.status === "concluida" && t.data && t.data < hoje);
  const idsConcluidas = new Set(concluidas.map((t) => t.id));
  const semConcluidas = restantes.filter((t) => !idsConcluidas.has(t.id));

  const visiveis = filtro === "hoje" ? semConcluidas.filter((t) => t.data === hoje) : semConcluidas;

  function grupoDe(t) {
    if (!t.data) return "Sem data";
    if (t.data === hoje) return "Hoje";
    if (t.data === amanha) return "Amanhã";
    if (t.data < fimSemana) return "Esta semana";
    return "Mais tarde";
  }

  const grupos = {};
  if (filtro === "todas") {
    for (const t of visiveis) {
      (grupos[grupoDe(t)] ||= []).push(t);
    }
  }

  function cartaoTarefa(t) {
    return (
      <div key={t.id} className={"cartao prio-" + (t.prioridade || "media") + (t.status === "concluida" ? " feita" : "")}>
        <button className="check" onClick={() => alternar(t)} title="Concluir">
          {t.status === "concluida" ? "☑" : "☐"}
        </button>
        <div className="corpo">
          <div className="titulo">{t.recorrencia ? "🔁 " : ""}{t.titulo}</div>
          <div className="meta">
            {t.data && <span>📅 {formatarData(t.data)}{t.hora ? ` · ${t.hora}` : ""}</span>}
            {t.categoria && <span className="cat">{t.categoria}</span>}
            {t.prioridade === "alta" && <span className="alta">alta</span>}
          </div>
          {t.descricao && <div className="desc">{t.descricao}</div>}
        </div>
        <div className="acoes">
          {t.data && (
            <button
              className="add-calendario"
              onClick={() =>
                baixarICS({ titulo: t.titulo, data: t.data, hora: t.hora, descricao: t.descricao })
              }
              title="Adicionar ao Calendário do iPhone"
            >
              📅
            </button>
          )}
          <button className="editar" onClick={() => abrirForm({ tarefa: t })} title="Editar">
            ✏️
          </button>
          {t.status !== "concluida" && (
            <button className="adiar" onClick={() => adiar(t)} title="Adiar 1 dia">
              💤
            </button>
          )}
          <button className="apagar" onClick={() => remover(t)} title="Apagar">
            🗑
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sub-painel">
      <div className="filtro">
        <button className={filtro === "hoje" ? "sel" : ""} onClick={() => setFiltro("hoje")}>
          Hoje
        </button>
        <button className={filtro === "todas" ? "sel" : ""} onClick={() => setFiltro("todas")}>
          Todas
        </button>
      </div>

      <div className="contador-tarefas">
        {pendentesHoje > 0 ? `${pendentesHoje} pendente${pendentesHoje === 1 ? "" : "s"} hoje` : "Tudo em dia por hoje 🎉"}
      </div>

      {filtro === "todas" && atrasadas.length > 0 && (
        <div className="atrasadas-bloco">
          <button className="toggle-atrasadas" onClick={() => setMostrarAtrasadas((v) => !v)}>
            {mostrarAtrasadas ? "▾" : "▸"} ⚠️ Atrasadas ({atrasadas.length})
          </button>
          {mostrarAtrasadas && <div className="lista-tarefas">{atrasadas.map(cartaoTarefa)}</div>}
        </div>
      )}

      {filtro === "todas" && concluidas.length > 0 && (
        <div className="atrasadas-bloco">
          <button className="toggle-atrasadas" onClick={() => setMostrarConcluidas((v) => !v)}>
            {mostrarConcluidas ? "▾" : "▸"} ✅ Concluídas ({concluidas.length})
          </button>
          {mostrarConcluidas && <div className="lista-tarefas">{concluidas.map(cartaoTarefa)}</div>}
        </div>
      )}

      {visiveis.length === 0 ? (
        <div className="vazio">
          {filtro === "hoje" ? (
            <p>Nada para hoje. 🎉</p>
          ) : atrasadas.length > 0 || concluidas.length > 0 ? (
            <p>Nada por aqui — veja acima.</p>
          ) : (
            <>
              <p>Nenhuma tarefa ainda.</p>
              <p className="dica">Toque em Nova tarefa, ou peça na Conversa: "me lembra de ligar para o Fernando amanhã às 10h".</p>
            </>
          )}
        </div>
      ) : filtro === "todas" ? (
        <>
          {ORDEM_GRUPOS_TAREFAS.filter((g) => grupos[g]?.length).map((g) => (
            <div key={g} className="grupo-tarefas">
              <div className="grupo-titulo">{g}</div>
              <div className="lista-tarefas">{grupos[g].map(cartaoTarefa)}</div>
            </div>
          ))}
        </>
      ) : (
        <div className="lista-tarefas">{visiveis.map(cartaoTarefa)}</div>
      )}
    </div>
  );
}

const ORDEM_GRUPOS_CONTAS = ["Hoje", "Amanhã", "Esta semana", "Mais tarde"];

function ListaContas({ contas, recarregar, setContas }) {
  const [titulo, setTitulo] = useState("");
  const [valor, setValor] = useState("");
  const [vencimento, setVencimento] = useState("");
  const [categoria, setCategoria] = useState("");

  const [mostrarAtrasadas, setMostrarAtrasadas] = useState(true);
  const [mostrarPagas, setMostrarPagas] = useState(false);
  const [novaAberta, setNovaAberta] = useState(false);
  const [editandoId, setEditandoId] = useState(null);
  const [edTitulo, setEdTitulo] = useState("");
  const [edValor, setEdValor] = useState("");
  const [edVencimento, setEdVencimento] = useState("");
  const [edCategoria, setEdCategoria] = useState("");

  async function adicionar(e) {
    e.preventDefault();
    if (!titulo.trim() || !vencimento) return;
    if (Number.isNaN(lerValor(valor))) return alert("Não entendi o valor. Escreva assim: 189,90");
    const nova = await criarConta({
      titulo: titulo.trim(),
      valor: lerValor(valor),
      vencimento,
      categoria: categoria.trim() || null,
    });
    setContas((lista) => [...lista, nova]);
    setNovaAberta(false);
    setTitulo("");
    setValor("");
    setVencimento("");
    setCategoria("");
    recarregar();
  }

  async function alternarPaga(c) {
    const novo = c.status === "pago" ? "pendente" : "pago";
    setContas((lista) => lista.map((x) => (x.id === c.id ? { ...x, status: novo } : x)));
    try {
      await atualizarConta(c.id, { status: novo });
    } finally {
      recarregar();
    }
  }

  async function remover(c) {
    if (!confirm(`Apagar "${c.titulo}"?`)) return;
    setContas((lista) => lista.filter((x) => x.id !== c.id));
    try {
      await apagarConta(c.id);
    } finally {
      recarregar();
    }
  }

  function iniciarEdicao(c) {
    setEditandoId(c.id);
    setEdTitulo(c.titulo || "");
    setEdValor(c.valor != null ? String(c.valor).replace(".", ",") : "");
    setEdVencimento(c.vencimento || "");
    setEdCategoria(c.categoria || "");
  }
  function cancelarEdicao() {
    setEditandoId(null);
  }
  async function salvarEdicao(e) {
    e.preventDefault();
    if (!edTitulo.trim() || !edVencimento) return;
    if (Number.isNaN(lerValor(edValor))) return alert("Não entendi o valor. Escreva assim: 189,90");
    const campos = {
      titulo: edTitulo.trim(),
      valor: lerValor(edValor),
      vencimento: edVencimento,
      categoria: edCategoria.trim() || null,
    };
    const id = editandoId;
    setContas((lista) => lista.map((x) => (x.id === id ? { ...x, ...campos } : x)));
    setEditandoId(null);
    try {
      await atualizarConta(id, campos);
    } finally {
      recarregar();
    }
  }

  const hoje = isoDe(new Date());
  const amanhaDate = new Date(hoje + "T12:00:00");
  amanhaDate.setDate(amanhaDate.getDate() + 1);
  const amanha = isoDe(amanhaDate);
  const fimSemanaDate = new Date(hoje + "T12:00:00");
  fimSemanaDate.setDate(fimSemanaDate.getDate() + 7);
  const fimSemana = isoDe(fimSemanaDate);

  // Mesma lógica das tarefas: atrasadas e pagas ficam recolhidas por padrão, o
  // resto é agrupado por proximidade do vencimento — sem isso, contas antigas já
  // pagas ficam poluindo a lista pra sempre.
  const atrasadas = contas.filter((c) => c.status !== "pago" && c.vencimento < hoje);
  const idsAtrasadas = new Set(atrasadas.map((c) => c.id));
  const pagas = contas.filter((c) => c.status === "pago" && !idsAtrasadas.has(c.id));
  const idsPagas = new Set(pagas.map((c) => c.id));
  const visiveis = contas.filter((c) => !idsAtrasadas.has(c.id) && !idsPagas.has(c.id));

  const somaPendente = visiveis
    .concat(atrasadas)
    .reduce((soma, c) => soma + (c.valor != null ? Number(c.valor) : 0), 0);
  const totalPendentes = visiveis.length + atrasadas.length;

  function grupoDe(c) {
    if (c.vencimento === hoje) return "Hoje";
    if (c.vencimento === amanha) return "Amanhã";
    if (c.vencimento < fimSemana) return "Esta semana";
    return "Mais tarde";
  }
  const grupos = {};
  for (const c of visiveis) {
    (grupos[grupoDe(c)] ||= []).push(c);
  }

  function cartaoConta(c) {
    if (editandoId === c.id) {
      return (
        <form key={c.id} className="form-nota cartao-edicao" onSubmit={salvarEdicao}>
          <input value={edTitulo} onChange={(e) => setEdTitulo(e.target.value)} autoFocus placeholder="Título" />
          <div className="linha-conta">
            <input
              value={edValor}
              onChange={(e) => setEdValor(e.target.value)}
              placeholder="Valor (R$)"
              inputMode="decimal"
            />
            <input type="date" value={edVencimento} onChange={(e) => setEdVencimento(e.target.value)} />
          </div>
          <input
            value={edCategoria}
            onChange={(e) => setEdCategoria(e.target.value)}
            placeholder="Categoria (opcional)"
          />
          <div className="linha-conta">
            <button type="submit" className="btn-principal" disabled={!edTitulo.trim() || !edVencimento}>
              Salvar
            </button>
            <button type="button" className="btn-cancelar" onClick={cancelarEdicao}>
              Cancelar
            </button>
          </div>
        </form>
      );
    }
    const atrasada = c.status !== "pago" && c.vencimento < hoje;
    return (
      <div key={c.id} className={"cartao" + (c.status === "pago" ? " feita" : "") + (atrasada ? " atrasada" : "")}>
        <button className="check" onClick={() => alternarPaga(c)} title="Marcar como paga">
          {c.status === "pago" ? "☑" : "☐"}
        </button>
        <div className="corpo">
          <div className="titulo">{c.titulo}</div>
          <div className="meta">
            <span>📅 {formatarData(c.vencimento)}</span>
            {c.valor != null && <span className="cat">{real(c.valor)}</span>}
            {c.fixa_id && <span className="cat">todo mês</span>}
            {c.categoria && <span className="cat">{c.categoria}</span>}
            {atrasada && <span className="alta">atrasada</span>}
          </div>
        </div>
        <div className="acoes">
          <button
            className="add-calendario"
            onClick={() =>
              baixarICS({
                titulo: `💰 ${c.titulo}`,
                data: c.vencimento,
                descricao: c.valor != null ? `Valor: R$ ${Number(c.valor).toFixed(2)}` : "",
              })
            }
            title="Adicionar ao Calendário do iPhone"
          >
            📅
          </button>
          <button className="editar" onClick={() => iniciarEdicao(c)} title="Editar">
            ✏️
          </button>
          <button className="apagar" onClick={() => remover(c)} title="Apagar">
            🗑
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sub-painel">
      <button type="button" className="btn-nova-nota" style={{ marginTop: 10 }} onClick={() => setNovaAberta((v) => !v)}>{novaAberta ? "Cancelar" : "Nova conta"}</button>
      {novaAberta && (
      <form className="form-conta" onSubmit={adicionar}>
        <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Conta de luz, IPTU..." />
        <div className="linha-conta">
          <input
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="Valor (R$)"
            inputMode="decimal"
          />
          <input value={vencimento} onChange={(e) => setVencimento(e.target.value)} type="date" />
        </div>
        <input
          value={categoria}
          onChange={(e) => setCategoria(e.target.value)}
          placeholder="Categoria (opcional): moradia, cartão, imposto..."
        />
        <button type="submit" className="btn-principal" disabled={!titulo.trim() || !vencimento}>
          + Adicionar conta
        </button>
      </form>
      )}

      {contas.length === 0 ? (
        <div className="vazio">
          <p>Nenhuma conta cadastrada.</p>
          <p className="dica">Peça na aba Conversa: "anota que tenho que pagar o IPTU dia 10".</p>
        </div>
      ) : (
        <>
          <div className="contador-tarefas">
            {totalPendentes > 0
              ? `${real(somaPendente)} em ${totalPendentes} conta${totalPendentes === 1 ? "" : "s"} pendente${totalPendentes === 1 ? "" : "s"}`
              : "Nenhuma conta pendente 🎉"}
          </div>

          {atrasadas.length > 0 && (
            <div className="atrasadas-bloco">
              <button className="toggle-atrasadas" onClick={() => setMostrarAtrasadas((v) => !v)}>
                {mostrarAtrasadas ? "▾" : "▸"} ⚠️ Atrasadas ({atrasadas.length})
              </button>
              {mostrarAtrasadas && <div className="lista-tarefas">{atrasadas.map(cartaoConta)}</div>}
            </div>
          )}

          {pagas.length > 0 && (
            <div className="atrasadas-bloco">
              <button className="toggle-atrasadas" onClick={() => setMostrarPagas((v) => !v)}>
                {mostrarPagas ? "▾" : "▸"} ✅ Pagas ({pagas.length})
              </button>
              {mostrarPagas && <div className="lista-tarefas">{pagas.map(cartaoConta)}</div>}
            </div>
          )}

          {visiveis.length === 0 ? (
            <div className="vazio">
              <p>Nada por aqui — veja acima.</p>
            </div>
          ) : (
            ORDEM_GRUPOS_CONTAS.filter((g) => grupos[g]?.length).map((g) => (
              <div key={g} className="grupo-tarefas">
                <div className="grupo-titulo">{g}</div>
                <div className="lista-tarefas">{grupos[g].map(cartaoConta)}</div>
              </div>
            ))
          )}
        </>
      )}
    </div>
  );
}

const DIAS_SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];

function Calendario({ tarefas, recarregar, setTarefas, contas, abrirForm }) {
  const [mesAtual, setMesAtual] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [diaSelecionado, setDiaSelecionado] = useState(() => isoDe(new Date()));
  const [sheetAberto, setSheetAberto] = useState(false);

  const [cirurgias, setCirurgias] = useState([]);
  const [contasJatai, setContasJatai] = useState([]);
  const [semJatai, setSemJatai] = useState(false);

  useEffect(() => {
    listarContasJatai()
      .then((l) => setContasJatai(l.map((c) => ({ ...c, id: "jatai" + c.id, titulo: `Jataí: ${c.titulo}` }))))
      .catch(() => setSemJatai(true));
  }, []);

  const [semCmot, setSemCmot] = useState(false);
  const [compromissos, setCompromissos] = useState([]);
  const [semGoogle, setSemGoogle] = useState("");

  useEffect(() => {
    let atual = true;
    const fim = new Date(mesAtual.getFullYear(), mesAtual.getMonth() + 1, 0);
    setCirurgias([]);
    listarCirurgias(isoDe(mesAtual), isoDe(fim))
      .then((l) => atual && (setCirurgias(l), setSemCmot(false)))
      .catch(() => atual && setSemCmot(true));
    setCompromissos([]);
    listarCompromissos(isoDe(mesAtual), isoDe(fim))
      .then((l) => atual && (setCompromissos(l), setSemGoogle("")))
      .catch((e) => atual && setSemGoogle(e.message || "Não consegui ler o Google Agenda agora."));
    return () => {
      atual = false;
    };
  }, [mesAtual]);

  const cirurgiasPorDia = useMemo(() => {
    const mapa = {};
    for (const c of cirurgias) (mapa[c.data] ||= []).push(c);
    return mapa;
  }, [cirurgias]);

  // Compromisso de vários dias aparece em cada um deles.
  const compromissosPorDia = useMemo(() => {
    const mapa = {};
    const inicio = isoDe(mesAtual);
    const ultimo = isoDe(new Date(mesAtual.getFullYear(), mesAtual.getMonth() + 1, 0));
    for (const e of compromissos) {
      const d = new Date((e.data > inicio ? e.data : inicio) + "T12:00:00");
      for (let iso = isoDe(d); iso <= e.fim && iso <= ultimo; iso = isoDe(d)) {
        (mapa[iso] ||= []).push(iso === e.data ? e : { ...e, hora: null });
        d.setDate(d.getDate() + 1);
      }
    }
    return mapa;
  }, [compromissos, mesAtual]);

  const itensPorDia = useMemo(() => {
    const mapa = {};
    for (const t of tarefas) {
      if (!t.data) continue;
      if (!mapa[t.data]) mapa[t.data] = { tarefas: [], contas: [] };
      mapa[t.data].tarefas.push(t);
    }
    for (const c of [...contas, ...contasJatai]) {
      if (!mapa[c.vencimento]) mapa[c.vencimento] = { tarefas: [], contas: [] };
      mapa[c.vencimento].contas.push(c);
    }
    return mapa;
  }, [tarefas, contas, contasJatai]);

  async function alternar(t) {
    const novo = t.status === "concluida" ? "pendente" : "concluida";
    setTarefas((lista) => lista.map((x) => (x.id === t.id ? { ...x, status: novo } : x)));
    try {
      await atualizarTarefa(t.id, { status: novo });
    } finally {
      recarregar();
    }
  }

  const ano = mesAtual.getFullYear();
  const mes = mesAtual.getMonth();
  const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();

  const celulas = [];
  for (let i = 0; i < primeiroDiaSemana; i++) celulas.push(null);
  for (let d = 1; d <= diasNoMes; d++) celulas.push(d);
  const linhas = Math.ceil(celulas.length / 7);

  function isoDoDia(d) {
    return `${ano}-${String(mes + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  const hoje = isoDe(new Date());
  const itensDia = itensPorDia[diaSelecionado] || { tarefas: [], contas: [] };
  const cirurgiasDia = cirurgiasPorDia[diaSelecionado] || [];
  const compromissosDia = compromissosPorDia[diaSelecionado] || [];
  const nomeMes = mesAtual.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

  const resumoMes = useMemo(() => {
    let t = 0,
      c = 0;
    for (const iso in itensPorDia) {
      if (!iso.startsWith(`${ano}-${String(mes + 1).padStart(2, "0")}`)) continue;
      t += itensPorDia[iso].tarefas.length;
      c += itensPorDia[iso].contas.length;
    }
    return { t, c };
  }, [itensPorDia, ano, mes]);

  return (
    <div className="calendario">
      <div className="cal-nav">
        <button onClick={() => setMesAtual(new Date(ano, mes - 1, 1))}>‹</button>
        <div className="cal-nav-meio">
          <strong>{nomeMes}</strong>
          {(resumoMes.t > 0 || resumoMes.c > 0) && (
            <span className="cal-resumo-mes">
              {resumoMes.t > 0 && `${resumoMes.t} tarefa${resumoMes.t > 1 ? "s" : ""}`}
              {resumoMes.t > 0 && resumoMes.c > 0 && " · "}
              {resumoMes.c > 0 && `${resumoMes.c} conta${resumoMes.c > 1 ? "s" : ""}`}
            </span>
          )}
        </div>
        <button onClick={() => setMesAtual(new Date(ano, mes + 1, 1))}>›</button>
      </div>
      {diaSelecionado !== hoje && (
        <button
          className="cal-btn-hoje"
          onClick={() => {
            setMesAtual(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
            setDiaSelecionado(hoje);
          }}
        >
          Ir para hoje
        </button>
      )}
      <div className="cal-semana">
        {DIAS_SEMANA.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="cal-grade" style={{ "--linhas": linhas }}>
        {celulas.map((d, i) => {
          if (d == null) return <div key={i} className="cal-dia vazia" />;
          const iso = isoDoDia(d);
          const item = itensPorDia[iso];
          const temAlta = item?.tarefas.some((t) => t.prioridade === "alta" && t.status !== "concluida");
          const pendentes = item ? item.tarefas.filter((t) => t.status !== "concluida").length : 0;
          const temConta = item && item.contas.length > 0;
          const ops = cirurgiasPorDia[iso] || [];
          const comps = compromissosPorDia[iso] || [];
          const total = (item ? item.tarefas.length + item.contas.length : 0) + ops.length + comps.length;
          // Em tela grande, o dia mostra os compromissos por escrito.
          const textos = [
            ...ops.map((c) => ["cirurgia", `${c.horario || ""} ${c.procedimento}`]),
            ...comps.map((e) => ["google", `${e.hora || ""} ${e.titulo}`]),
            ...(item?.tarefas || []).filter((t) => t.status !== "concluida").map((t) => ["tarefa", `${t.hora || ""} ${t.titulo}`]),
            ...(item?.contas || []).filter((c) => c.status !== "pago").map((c) => ["conta", c.titulo]),
          ];
          return (
            <button
              key={i}
              className={
                "cal-dia" +
                (iso === diaSelecionado ? " sel" : "") +
                (iso === hoje ? " hoje" : "") +
                (temAlta ? " urgente" : "")
              }
              onClick={() => {
                setDiaSelecionado(iso);
                setSheetAberto(true);
              }}
            >
              <span className="cal-dia-num">{d}</span>
              {total > 0 && (
                <span className="cal-pontos">
                  {ops.length > 0 && <span className="cal-ponto cirurgia" />}
                  {comps.length > 0 && <span className="cal-ponto google" />}
                  {pendentes > 0 && <span className={"cal-ponto tarefa" + (temAlta ? " alta" : "")} />}
                  {temConta && <span className="cal-ponto conta" />}
                </span>
              )}
              {textos.length > 0 && (
                <span className="cal-textos">
                  {textos.slice(0, 3).map(([tipo, txt], k) => (
                    <span key={k} className={tipo}>{txt}</span>
                  ))}
                  {textos.length > 3 && <small>mais {textos.length - 3}</small>}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {semJatai && <p className="dica cal-sem-cmot">Não consegui buscar as contas do Jataí agora.</p>}
      {semGoogle && <p className="dica cal-sem-cmot">{semGoogle}</p>}
      {semCmot && <p className="dica cal-sem-cmot">Não consegui buscar as cirurgias do Instituto Khouri agora.</p>}

      {sheetAberto && (
        <div className="cal-sheet-fundo" onClick={() => setSheetAberto(false)}>
          <div className="cal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cal-sheet-alca" />
            <div className="cal-lista-titulo">{formatarData(diaSelecionado)}</div>
            {cirurgiasDia.map((c, k) => (
              <div key={"op" + k} className="cal-item cirurgia">
                <div className="cal-item-corpo">
                  <div className="cal-item-titulo">{c.procedimento}</div>
                  <div className="cal-item-meta">{[c.horario, c.paciente, c.hospital].filter(Boolean).join(" · ")}</div>
                </div>
              </div>
            ))}
            {compromissosDia.map((e) => (
              <div key={"g" + e.id} className="cal-item google">
                <div className="cal-item-corpo">
                  <div className="cal-item-titulo">{e.titulo}</div>
                  <div className="cal-item-meta">{[e.hora ? (e.fim === e.data ? `${e.hora} às ${e.horaFim}` : e.hora) : e.data === e.fim ? "Dia inteiro" : `Até ${formatarData(e.fim)}`, e.local, "Google Agenda"].filter(Boolean).join(" · ")}</div>
                </div>
              </div>
            ))}
            {itensDia.tarefas.length === 0 && itensDia.contas.length === 0 ? (
              cirurgiasDia.length === 0 && compromissosDia.length === 0 && <p className="dica">Nada marcado neste dia.</p>
            ) : (
              <>
                {itensDia.tarefas.map((t) => (
                  <div key={"t" + t.id} className={"cal-item prio-" + (t.prioridade || "media") + (t.status === "concluida" ? " feita" : "")}>
                    <button className="check" onClick={() => alternar(t)} title="Concluir">
                      {t.status === "concluida" ? "☑" : "☐"}
                    </button>
                    <div className="cal-item-corpo" role="button" tabIndex={0} onClick={() => abrirForm({ tarefa: t })} onKeyDown={(e) => e.key === "Enter" && abrirForm({ tarefa: t })}>
                      <div className="cal-item-titulo">{t.titulo}</div>
                      {(t.hora || t.categoria) && (
                        <div className="cal-item-meta">
                          {t.hora && <span>🕐 {t.hora}</span>}
                          {t.categoria && <span>{t.categoria}</span>}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {itensDia.contas.map((c) => (
                  <div key={"c" + c.id} className="cal-item conta">
                    <span className="cal-item-icone">💰</span>
                    <div className="cal-item-corpo">
                      <div className="cal-item-titulo">{c.titulo}</div>
                      {c.valor != null && <div className="cal-item-meta">R$ {Number(c.valor).toFixed(2)}</div>}
                    </div>
                  </div>
                ))}
              </>
            )}
            <button type="button" className="btn-secundario cal-nova" onClick={() => abrirForm({ data: diaSelecionado })}>Nova tarefa neste dia</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function formatarData(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-");
  if (!d) return iso;
  return `${d}/${m}/${a}`;
}

/* ---------------- Backup ---------------- */
function PainelBackup({ fechar, abrirSobre }) {
  const [info, setInfo] = useState(null);
  const [erro, setErro] = useState("");
  const [calStatus, setCalStatus] = useState(null);
  const [pushEstado, setPushEstado] = useState(""); // "" | "inscrito" | "ativando" | "negado" | "indisponivel"
  const [pushTeste, setPushTeste] = useState("");

  useEffect(() => {
    backupInfo()
      .then(setInfo)
      .catch(() => setErro("Não consegui verificar o backup agora."));
    calendarioStatus()
      .then(setCalStatus)
      .catch(() => {});
    if ("serviceWorker" in navigator && "PushManager" in window) {
      navigator.serviceWorker.ready
        .then((r) => r.pushManager.getSubscription())
        .then((s) => setPushEstado(s ? "inscrito" : ""))
        .catch(() => {});
    } else {
      setPushEstado("indisponivel");
    }
  }, []);

  async function ativarPush() {
    setPushEstado("ativando");
    try {
      const resultado = await ativarNotificacoesPush();
      setPushEstado(resultado === "ok" ? "inscrito" : resultado);
    } catch {
      setPushEstado("erro");
    }
  }

  async function testarPush() {
    setPushTeste("enviando");
    try {
      await pushTestar();
      setPushTeste("enviado");
    } catch {
      setPushTeste("erro");
    }
  }

  return (
    <div className="modal-fundo" onClick={fechar}>
      <div className="modal-backup" onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo">
          <strong>💾 Backup dos dados</strong>
          <button className="fechar" onClick={fechar}>
            ✕
          </button>
        </div>

        <p className="dica">
          Este arquivo contém todas as suas tarefas, contas, contatos e senhas do Cofre
          (criptografadas). Não inclui fotos ou vídeos.
        </p>

        {erro && <p className="erro">{erro}</p>}
        {info && info.existe && (
          <p className="info-backup">
            Tamanho atual: <strong>{info.tamanhoLegivel}</strong>
            <br />
            Última alteração: {new Date(info.modificadoEm).toLocaleString("pt-BR")}
          </p>
        )}
        {info && !info.existe && <p className="dica">Ainda não há dados para fazer backup.</p>}

        <a className="btn-principal btn-baixar" href="/api/backup" download>
          ⬇️ Baixar backup agora
        </a>

        <p className="dica">
          Guarde este arquivo no iCloud Drive, Google Drive ou envie por e-mail para você
          mesmo. Recomendo baixar um novo backup pelo menos uma vez por semana.
        </p>

        {info && info.existe && (
          <p className="dica">
            {info.emailAtivo ? "🟢" : "⚪️"} Backup semanal automático por e-mail —{" "}
            {!info.emailAtivo
              ? "não configurado"
              : info.ultimoBackupEmail
                ? `último em ${new Date(info.ultimoBackupEmail).toLocaleString("pt-BR")}`
                : "ligado, o próximo sai na segunda-feira"}
            {info.erroBackupEmail && (
              <>
                <br />⚠️ Última falha: {info.erroBackupEmail}
              </>
            )}
          </p>
        )}
        {info && info.existe && (
          <p className="dica">
            {info.nuvemAtiva ? "🟢" : "⚪️"} Backup diário na nuvem (Backblaze) —{" "}
            {info.nuvemAtiva
              ? info.ultimoBackupNuvem
                ? `último em ${new Date(info.ultimoBackupNuvem).toLocaleString("pt-BR")}`
                : "ativo, primeira cópia em instantes"
              : "não configurado"}
            {info.erroBackupNuvem && (
              <>
                <br />⚠️ Última falha: {info.erroBackupNuvem}
              </>
            )}
          </p>
        )}

        <hr className="separador" />

        <strong>🔐 Acesso</strong>
        <p className="dica">
          A Bella pede senha ou Face ID para entrar. Se perder o celular, use "Sair de todos os
          aparelhos" em outro aparelho.
        </p>
        <button
          className="btn-secundario"
          onClick={async () => {
            await fetch("/api/auth/sair", { method: "POST" }).catch(() => {});
            window.location.reload();
          }}
        >
          Sair neste aparelho
        </button>{" "}
        <button
          className="btn-secundario"
          onClick={async () => {
            if (!window.confirm("Sair da Bella em todos os aparelhos? Você vai precisar entrar de novo em cada um.")) return;
            await fetch("/api/auth/sair-de-todos", { method: "POST" }).catch(() => {});
            window.location.reload();
          }}
        >
          Sair de todos os aparelhos
        </button>

        <hr className="separador" />

        <strong>Calendário e Google Drive</strong>
        {calStatus ? (
          <ul className="lista-status-calendario">
            <li>
              {calStatus.apple ? "🟢" : "⚪️"} Calendário da Apple (iPhone/iPad) —{" "}
              {calStatus.apple ? "conectado" : "não conectado"}
            </li>
            <li>
              {calStatus.google ? "🟢" : "⚪️"} Google Calendar — {calStatus.google ? "conectado" : "não conectado"}
            </li>
            <li>
              {calStatus.drive ? "🟢" : "⚪️"} Relatórios no Google Drive —{" "}
              {!calStatus.drive ? "não conectado" : calStatus.driveFaltam ? `faltam ${calStatus.driveFaltam} para salvar` : "todos salvos"}
            </li>
          </ul>
        ) : (
          <p className="dica">Verificando…</p>
        )}
        {calStatus && !calStatus.apple && (
          <p className="dica">
            Quando você gerar a senha de app do seu Apple ID e eu configurar no servidor, toda
            tarefa e conta com data passa a aparecer sozinha no Calendário do iPhone.
          </p>
        )}
        {calStatus?.agendaErro && <p className="erro">{calStatus.agendaErro}</p>}
        {calStatus?.drive && calStatus.driveErro && <p className="erro">{calStatus.driveErro}</p>}
        {calStatus && calStatus.googleConfigurado && (!calStatus.google || !calStatus.drive || calStatus.driveErro || calStatus.agendaErro) && (
          <a className="btn-principal btn-baixar" href="/api/calendario/google/conectar">
            Conectar Google (agenda e Drive)
          </a>
        )}
        {calStatus && !calStatus.googleConfigurado && (
          <p className="dica">O Google (agenda e Drive) ainda não foi configurado no servidor.</p>
        )}

        <hr className="separador" />

        <strong>🔔 Notificações no iPhone</strong>
        {pushEstado === "indisponivel" && (
          <p className="dica">
            Seu navegador não suporta isso, ou o app ainda não foi "Adicionado à Tela de Início" —
            no iPhone, a notificação só funciona depois de instalado assim.
          </p>
        )}
        {pushEstado === "negado" && (
          <p className="dica">
            Notificação bloqueada. Vá em Ajustes do iPhone → Bella → Notificações e permita, depois
            tente de novo.
          </p>
        )}
        {pushEstado === "erro" && <p className="erro">Não consegui ativar agora. Tente de novo.</p>}
        {(pushEstado === "" || pushEstado === "ativando" || pushEstado === "erro") && (
          <>
            <p className="dica">
              Ative pra receber o resumo diário e lembretes direto na tela do iPhone, mesmo com a
              Bella fechada.
            </p>
            <button type="button" className="btn-principal btn-baixar" onClick={ativarPush} disabled={pushEstado === "ativando"}>
              {pushEstado === "ativando" ? "Ativando…" : "🔔 Ativar notificações"}
            </button>
          </>
        )}
        {pushEstado === "inscrito" && (
          <>
            <p className="dica">🟢 Notificações ativadas neste dispositivo.</p>
            <button type="button" className="btn-principal btn-baixar" onClick={testarPush} disabled={pushTeste === "enviando"}>
              {pushTeste === "enviando" ? "Enviando…" : "Testar notificação"}
            </button>
            {pushTeste === "enviado" && <p className="dica">Enviada! Deve chegar em alguns segundos.</p>}
            {pushTeste === "erro" && <p className="erro">Não consegui enviar o teste agora.</p>}
          </>
        )}

        <hr className="separador" />
        <button type="button" className="link-sobre" onClick={abrirSobre}>
          ℹ️ Sobre a Bella / Ajuda
        </button>
      </div>
    </div>
  );
}

/* ---------------- Sobre / Ajuda ---------------- */
function PainelSobre({ fechar }) {
  return (
    <div className="modal-fundo" onClick={fechar}>
      <div className="modal-backup" onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo">
          <strong>ℹ️ Sobre a Bella</strong>
          <button className="fechar" onClick={fechar}>
            ✕
          </button>
        </div>

        <p className="dica">
          Assistente pessoal por voz e texto — organiza tarefas, contas, contatos e senhas,
          lê fotos/PDFs de documentos, escreve relatórios médicos, cadastra cirurgias no CMOT
          quando você pedir, e te avisa todo dia às 7h com o resumo do que vem por aí.
        </p>

        <hr className="separador" />

        <strong>📱 Como instalar no celular</strong>
        <p className="dica">
          <strong>iPhone/iPad (Safari):</strong> abra a Bella no Safari → toque em Compartilhar
          ⬆️ → "Adicionar à Tela de Início". Sem isso instalado, a notificação push não funciona.
        </p>
        <p className="dica">
          <strong>Android (Chrome):</strong> abra no Chrome → ⋮ → "Instalar aplicativo".
        </p>

        <hr className="separador" />

        <strong>⚙️ O que ela faz</strong>
        <ul className="lista-sobre">
          <li>💬 Conversa por voz ou texto, lembra o que você pede (tarefas, contas)</li>
          <li>📅 Agenda em calendário — tarefas e contas por dia, marca concluído direto ali</li>
          <li>📷 Lê várias fotos e PDFs de uma vez, junto com o seu pedido (boleto vira conta, apólice vira lembrete de parcela)</li>
          <li>🔒 Cofre de senhas com PIN, organizado em pastas, aceita anexar arquivos</li>
          <li>📇 Contatos com WhatsApp pessoal/profissional — importa tudo de uma vez via .vcf</li>
          <li>📝 Escreve relatório, glosa, orçamento, atestado e receita em PDF e guarda na aba Relatórios, com a situação de cada um</li>
          <li>🏥 Cadastra ou consulta cirurgias no CMOT, só quando você pedir</li>
          <li>🧠 Memória de longo prazo — guarda fatos que valem sempre, não só do dia</li>
          <li>🗣️ Voz natural (Google) além da voz padrão do navegador</li>
          <li>📆 Sincroniza automaticamente com o Calendário do iPhone (e Google, se conectado)</li>
          <li>🔔 Notificação push e resumo diário por e-mail, mesmo com o app fechado</li>
          <li>🌗 Modo escuro automático ou manual</li>
        </ul>

        <hr className="separador" />

        <strong>💡 Dicas rápidas</strong>
        <ul className="lista-sobre">
          <li>Toque em Falar e dite com calma: o texto aparece na caixa, e só vai quando você enviar</li>
          <li>"Guarda isso" salva uma memória; "usa o modelo X" reaproveita um documento aprovado</li>
          <li>O menu no topo (três pontos) tem backup, calendário, voz e tema</li>
        </ul>
      </div>
    </div>
  );
}

/* ---------------- Voz da Bella ---------------- */
function PainelVoz({ fechar }) {
  const [vozes, setVozes] = useState([]);
  const [vozesGoogle, setVozesGoogle] = useState([]);
  const [escolhida, setEscolhida] = useState(vozEscolhida);
  const [testando, setTestando] = useState("");

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    function atualizar() {
      const todas = window.speechSynthesis.getVoices();
      setVozes(todas.filter((v) => v.lang?.toLowerCase().startsWith("pt")));
    }
    atualizar();
    window.speechSynthesis.addEventListener("voiceschanged", atualizar);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", atualizar);
  }, []);

  useEffect(() => {
    vozStatus()
      .then((s) => setVozesGoogle(s.disponivel ? s.vozes : []))
      .catch(() => {});
    return pararFala;
  }, []);

  // Tocar numa voz já escolhe e faz ela falar.
  function escolher(id) {
    setEscolhida(id);
    localStorage.setItem(CHAVE_VOZ_ESCOLHIDA, id);
    setTestando(id);
    liberarSom();
    falar("Oi, Aedo! Seu relatório ficou pronto. Quer que eu te lembre das cirurgias de amanhã?", () => setTestando(""), id);
  }

  const atual = escolhida === "google:" && vozesGoogle.length ? `google:${vozesGoogle[0].id}` : escolhida;
  const opcao = (id, nome) => (
    <button key={id} type="button" className={"voz-opcao" + (atual === id ? " sel" : "")} aria-pressed={atual === id} onClick={() => escolher(id)}>
      <span className="voz-nome">{nome}</span>
      <small>{testando === id ? "Falando" : atual === id ? "Em uso" : "Ouvir e usar"}</small>
    </button>
  );
  const novas = vozesGoogle.filter((v) => v.id.includes("Chirp3"));
  const antigas = vozesGoogle.filter((v) => !v.id.includes("Chirp3"));

  return (
    <div className="modal-fundo" onClick={fechar}>
      <div className="modal-backup" onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo">
          <strong>Voz da Bella</strong>
          <button className="fechar" onClick={fechar} aria-label="Fechar">✕</button>
        </div>
        <p className="dica">Toque em uma voz para ouvir. A última que você tocar fica valendo neste aparelho.</p>
        {novas.length > 0 && <div className="lista-vozes">{novas.map((v) => opcao(`google:${v.id}`, v.nome))}</div>}
        <details className="outras-vozes" open={!novas.length}>
          <summary>Outras vozes, mais artificiais</summary>
          <div className="lista-vozes">
            {antigas.map((v) => opcao(`google:${v.id}`, v.nome))}
            {vozes.map((v) => opcao(v.name, `${v.name} (do aparelho)`))}
          </div>
        </details>
      </div>
    </div>
  );
}

/* ---------------- Memória de longo prazo ---------------- */
function PainelMemoria({ fechar }) {
  const [sub, setSub] = useState("memorias"); // memorias | modelos
  const [memorias, setMemorias] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [modelos, setModelos] = useState([]);
  const [carregandoModelos, setCarregandoModelos] = useState(true);
  const [modeloAberto, setModeloAberto] = useState(null);

  useEffect(() => {
    listarMemorias()
      .then(setMemorias)
      .catch(() => {})
      .finally(() => setCarregando(false));
    listarModelos()
      .then(setModelos)
      .catch(() => {})
      .finally(() => setCarregandoModelos(false));
  }, []);

  async function remover(id) {
    if (!confirm("Apagar esta memória? A Bella vai esquecer disso.")) return;
    setMemorias((m) => m.filter((x) => x.id !== id));
    await apagarMemoria(id).catch(() => {});
  }

  async function removerModelo(id) {
    if (!confirm("Apagar este modelo de documento?")) return;
    setModelos((m) => m.filter((x) => x.id !== id));
    if (modeloAberto === id) setModeloAberto(null);
    await apagarModelo(id).catch(() => {});
  }

  return (
    <div className="modal-fundo" onClick={fechar}>
      <div className="modal-backup" onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo">
          <strong>{sub === "memorias" ? "🧠 O que a Bella sabe" : "📐 Modelos de documento"}</strong>
          <button className="fechar" onClick={fechar}>
            ✕
          </button>
        </div>

        <div className="subabas">
          <button className={sub === "memorias" ? "sel" : ""} onClick={() => setSub("memorias")}>
            🧠 Memórias
          </button>
          <button className={sub === "modelos" ? "sel" : ""} onClick={() => setSub("modelos")}>
            📐 Modelos
          </button>
        </div>

        {sub === "memorias" && (
          <>
            <p className="dica">
              Fatos e contextos que ela guarda pra sempre, em qualquer conversa — diferente do
              chat do dia, que reinicia todo dia. Ela mesma decide o que vale guardar; aqui você
              pode conferir e apagar o que quiser.
            </p>

            {carregando && <p className="dica">Carregando…</p>}
            {!carregando && memorias.length === 0 && (
              <p className="dica">Nenhuma memória guardada ainda.</p>
            )}
            {memorias.length > 0 && (
              <div className="lista-memorias">
                {memorias.map((m) => (
                  <div key={m.id} className="memoria-item">
                    <span>{m.conteudo}</span>
                    <button onClick={() => remover(m.id)} title="Apagar esta memória">
                      🗑
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {sub === "modelos" && (
          <>
            <p className="dica">
              Estruturas de relatórios/atestados já aprovados, guardadas pra reusar sem montar
              do zero. Peça "guarda esse modelo" depois que aprovar um documento; da próxima vez
              é só pedir "usa o modelo X".
            </p>

            {carregandoModelos && <p className="dica">Carregando…</p>}
            {!carregandoModelos && modelos.length === 0 && (
              <p className="dica">Nenhum modelo guardado ainda.</p>
            )}
            {modelos.length > 0 && (
              <div className="lista-memorias">
                {modelos.map((md) => {
                  const aberto = modeloAberto === md.id;
                  return (
                    <div key={md.id} className="modelo-item">
                      <div className="modelo-cabecalho" onClick={() => setModeloAberto(aberto ? null : md.id)}>
                        <span>{aberto ? "▾" : "▸"} {md.nome}</span>
                        <button onClick={(e) => { e.stopPropagation(); removerModelo(md.id); }} title="Apagar este modelo">
                          🗑
                        </button>
                      </div>
                      {aberto && (
                        <div className="modelo-preview">
                          <strong>{md.titulo}</strong>
                          {md.subtitulo && <div className="dica">{md.subtitulo}</div>}
                          {(md.secoes || []).map((s, i) => (
                            <div key={i} className="modelo-secao">
                              <strong>{s.titulo}</strong>
                              <p>{s.texto}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------- Contatos (para enviar WhatsApp) ---------------- */
function Contatos() {
  const [contatos, setContatos] = useState([]);
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [conta, setConta] = useState("pessoal");
  const [carregando, setCarregando] = useState(true);
  const [importados, setImportados] = useState(null); // lista pra revisar antes de confirmar
  const [contaImportacao, setContaImportacao] = useState("pessoal");
  const [importando, setImportando] = useState(false);
  const arquivoVcfRef = useRef(null);

  useEffect(() => {
    recarregar();
  }, []);

  async function recarregar() {
    try {
      setContatos(await listarContatos());
    } catch {
      /* offline */
    } finally {
      setCarregando(false);
    }
  }

  async function adicionar(e) {
    e.preventDefault();
    if (!nome.trim() || !telefone.trim()) return;
    const novo = await criarContato({ nome: nome.trim(), telefone: telefone.trim(), conta });
    setContatos((c) => [...c, novo].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
    setNome("");
    setTelefone("");
  }

  async function remover(id) {
    if (!confirm("Apagar este contato?")) return;
    setContatos((c) => c.filter((x) => x.id !== id));
    await apagarContato(id).catch(() => {});
  }

  async function selecionarArquivoVcf(e) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    const texto = await arquivo.text();
    const extraidos = parseVCF(texto);
    if (extraidos.length === 0) {
      alert("Não encontrei nenhum contato válido nesse arquivo.");
      return;
    }
    const jaExistentes = new Set(contatos.map((c) => c.telefone.replace(/\D/g, "")));
    const novos = extraidos.filter((c) => !jaExistentes.has(c.telefone.replace(/\D/g, "")));
    setImportados({ novos, repetidos: extraidos.length - novos.length });
  }

  async function confirmarImportacao() {
    if (!importados) return;
    setImportando(true);
    try {
      const { importados: ok } = await importarContatos(importados.novos, contaImportacao);
      await recarregar();
      setImportados(null);
      alert(`${ok} contato${ok === 1 ? "" : "s"} importado${ok === 1 ? "" : "s"} com sucesso.`);
    } catch {
      alert("Não consegui importar agora. Nenhum contato foi salvo — tente de novo.");
    } finally {
      setImportando(false);
    }
  }

  return (
    <div className="painel-contatos">
      <form className="form-contato" onSubmit={adicionar}>
        <input placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} />
        <input
          placeholder="Telefone com DDD (ex.: 71999998888)"
          inputMode="tel"
          value={telefone}
          onChange={(e) => setTelefone(e.target.value)}
        />
        <div className="conta-opcoes">
          <button type="button" className={conta === "pessoal" ? "sel" : ""} onClick={() => setConta("pessoal")}>
            Pessoal
          </button>
          <button
            type="button"
            className={conta === "profissional" ? "sel" : ""}
            onClick={() => setConta("profissional")}
          >
            Profissional
          </button>
        </div>
        <button type="submit" className="btn-principal" disabled={!nome.trim() || !telefone.trim()}>
          + Adicionar contato
        </button>
      </form>

      <button type="button" className="btn-importar-contatos" onClick={() => arquivoVcfRef.current?.click()}>
        📇 Importar contatos do iPhone (.vcf)
      </button>
      <input
        ref={arquivoVcfRef}
        type="file"
        accept=".vcf,text/vcard,text/x-vcard,text/directory"
        style={{ display: "none" }}
        onChange={selecionarArquivoVcf}
      />

      {!carregando && contatos.length === 0 && (
        <div className="vazio">
          <p>Nenhum contato salvo ainda.</p>
          <p className="dica">
            Depois de salvar, é só pedir na Conversa: <em>"Bella, manda mensagem pro Fernando no profissional"</em>.
          </p>
        </div>
      )}

      <div className="lista-contatos">
        {contatos.map((c) => (
          <div key={c.id} className="cartao-contato">
            <div className="corpo">
              <div className="titulo">{c.nome}</div>
              <div className="meta">
                <span>{c.telefone}</span>
                <span className={"selo " + c.conta}>{c.conta}</span>
              </div>
            </div>
            <button className="apagar" onClick={() => remover(c.id)} title="Apagar">🗑</button>
          </div>
        ))}
      </div>

      {importados && (
        <div className="modal-fundo" onClick={() => !importando && setImportados(null)}>
          <div className="modal-backup" onClick={(e) => e.stopPropagation()}>
            <div className="modal-topo">
              <strong>📇 Importar contatos</strong>
              {!importando && (
                <button className="fechar" onClick={() => setImportados(null)}>
                  ✕
                </button>
              )}
            </div>
            <p className="dica">
              Encontrei <strong>{importados.novos.length}</strong> contato{importados.novos.length === 1 ? "" : "s"} novo{importados.novos.length === 1 ? "" : "s"} nesse arquivo
              {importados.repetidos > 0 && ` (${importados.repetidos} já estavam salvos e foram ignorados)`}.
            </p>
            <p className="dica">Salvar todos como:</p>
            <div className="conta-opcoes">
              <button type="button" className={contaImportacao === "pessoal" ? "sel" : ""} onClick={() => setContaImportacao("pessoal")}>
                Pessoal
              </button>
              <button type="button" className={contaImportacao === "profissional" ? "sel" : ""} onClick={() => setContaImportacao("profissional")}>
                Profissional
              </button>
            </div>
            <button type="button" className="btn-principal btn-baixar" onClick={confirmarImportacao} disabled={importando || importados.novos.length === 0}>
              {importando ? "Importando…" : `Importar ${importados.novos.length} contato${importados.novos.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
