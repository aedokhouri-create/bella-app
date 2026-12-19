// Conversa com a Bella: texto, ditado, fotos e PDFs juntos, e os documentos prontos.
import { useEffect, useRef, useState } from "react";
import { enviarMensagem, buscarResposta } from "./api.js";
import { cumprimentar, falar, pararFala, aoMudarFala, liberarSom } from "./voz.js";
import { prepararAnexo } from "./fotos.js";
import { abrirArquivo } from "./Relatorios.jsx";
import { isoDe, formatarData } from "./App.jsx";
import MeuDia from "./MeuDia.jsx";
import Icone from "./Icone.jsx";
import { BotaoColar, BotaoCopiar, EscolherPartes, dividir } from "./Trechos.jsx";
import { levarAoCofre } from "./Cofre.jsx";
import BellaViva from "./BellaViva.jsx";
import { visualDoDia } from "./visual.js";

const MAX_ANEXOS = 10;
const MAX_TOTAL = 20 * 1024 * 1024; // tamanho já codificado
const CHAVE_PEDIDO = "bella_pedido_aberto";
const chaveDeHoje = () => "nina_chat_" + isoDe(new Date());

const ERROS_MIC = {
  "not-allowed": "Preciso de permissão para usar o microfone. No iPhone: Ajustes, Safari, Microfone.",
  "no-speech": "Não ouvi nada. Toque em Falar e comece logo em seguida.",
  "audio-capture": "Não encontrei um microfone.",
  network: "O ditado precisa de internet. Confira a conexão e tente de novo.",
};

// O que vai para a IA: só o texto, com a lembrança de que havia anexo.
const paraHistorico = (lista) =>
  lista.map((m) => ({
    role: m.role,
    text: m.role === "user" && m.anexos?.length ? `${m.text}\n[${m.anexos.length} anexo(s) nesta mensagem]`.trim() : m.text,
  }));

export default function Conversa({ ttsOn, aposCriarTarefa, aposCriarConta, pedido, irPara, tarefas, contas, concluir, aoMudarEstado }) {
  const [mensagens, setMensagens] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(chaveDeHoje())) || [];
    } catch {
      return [];
    }
  });
  const [texto, setTexto] = useState("");
  const [anexos, setAnexos] = useState([]);
  const [preparando, setPreparando] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [ouvindo, setOuvindo] = useState(false);
  const [falando, setFalando] = useState(false);
  const [maosLivres, setMaosLivres] = useState(false);
  const [aviso, setAviso] = useState("");
  const [partesDe, setPartesDe] = useState(null); // mensagem aberta para escolher partes
  const fimRef = useRef(null);
  const recogRef = useRef(null);
  const maosLivresRef = useRef(false);
  const ttsRef = useRef(ttsOn);
  const arquivoRef = useRef(null);
  const textoRef = useRef(null);
  const trabalhando = useRef(false);

  maosLivresRef.current = maosLivres;
  ttsRef.current = ttsOn;

  const visual = visualDoDia();
  const estado = ouvindo ? "ouvindo" : ocupado ? "pensando" : falando ? "falando" : mensagens.length ? "quieta" : "inicio";
  useEffect(() => aoMudarEstado(mensagens.length ? estado : "inicio"), [estado, mensagens.length]);
  useEffect(() => {
    aoMudarFala(setFalando);
    return () => aoMudarFala(() => {});
  }, []);

  useEffect(() => {
    if (!pedido) return;
    setTexto(pedido.texto);
    textoRef.current?.focus();
  }, [pedido]);

  // A caixa cresce com o texto, até um limite.
  useEffect(() => {
    const c = textoRef.current;
    if (!c) return;
    c.style.height = "auto";
    c.style.height = `${Math.min(c.scrollHeight, 260)}px`;
    if (ouvindo) c.scrollTop = c.scrollHeight;
  }, [texto, ouvindo]);

  useEffect(() => {
    try {
      localStorage.setItem(chaveDeHoje(), JSON.stringify(mensagens));
    } catch {
      // Memória do aparelho cheia: guarda a conversa sem as miniaturas.
      try {
        localStorage.setItem(chaveDeHoje(), JSON.stringify(mensagens.map((m) => ({ ...m, foto: undefined, anexos: m.anexos?.map((a) => ({ nome: a.nome })) }))));
      } catch {}
    }
    if (mensagens.length) fimRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensagens, ocupado]);

  // Saiu do app no meio de um pedido: ao voltar, busca a resposta que ficou no servidor.
  useEffect(() => {
    const aberto = localStorage.getItem(CHAVE_PEDIDO);
    if (aberto && mensagens.at(-1)?.role === "user") receber(aberto, buscarResposta(aberto));
    else localStorage.removeItem(CHAVE_PEDIDO);
  }, []);

  async function receber(id, promessa) {
    if (trabalhando.current) return;
    trabalhando.current = true;
    setOcupado(true);
    try {
      // Se a ligação caiu, o servidor continua trabalhando: busca lá.
      const { reply, ...resto } = await promessa.catch((e) => {
        if (e instanceof TypeError || e.message === "Erro na requisição") return buscarResposta(id);
        throw e;
      });
      setMensagens((m) => [...m, { role: "assistant", text: reply, ...resto }]);
      const depois = () => maosLivresRef.current && ouvir();
      if (ttsRef.current) falar(reply, depois);
      else depois();
      if (resto.tarefas?.length) aposCriarTarefa();
      if (resto.contas?.length || resto.contasMudaram) aposCriarConta();
    } catch (e) {
      setMensagens((m) => [...m, { role: "assistant", text: e.message || "Não consegui responder agora. Tente de novo." }]);
    } finally {
      localStorage.removeItem(CHAVE_PEDIDO);
      trabalhando.current = false;
      setOcupado(false);
    }
  }

  function enviar(ditado) {
    const msg = (ditado ?? texto).trim();
    if ((!msg && !anexos.length) || ocupado || preparando) return;
    pararDitado();
    pararFala();
    setAviso("");
    if (ttsOn) liberarSom();
    const id = crypto.randomUUID();
    localStorage.setItem(CHAVE_PEDIDO, id);
    const historico = paraHistorico(mensagens);
    const enviados = anexos;
    setMensagens((m) => [...m, { role: "user", text: msg, anexos: enviados.map(({ nome, mini }) => ({ nome, mini })) }]);
    setTexto("");
    setAnexos([]);
    receber(id, enviarMensagem(msg, historico, enviados.map(({ base64, mediaType }) => ({ base64, mediaType })), id));
  }

  async function anexar(arquivos) {
    const lista = [...arquivos].filter((f) => f.type.startsWith("image/") || f.type === "application/pdf" || /\.(pdf|heic)$/i.test(f.name));
    if (!lista.length) return;
    setAviso("");
    const cabem = lista.slice(0, MAX_ANEXOS - anexos.length);
    if (cabem.length < lista.length) setAviso(`Dá para mandar até ${MAX_ANEXOS} por vez. Mande o resto na próxima mensagem.`);
    setPreparando((n) => n + 1);
    let total = anexos.reduce((s, a) => s + a.base64.length, 0);
    for (const f of cabem) {
      try {
        const a = { ...(await prepararAnexo(f)), id: crypto.randomUUID() };
        total += a.base64.length;
        if (total > MAX_TOTAL) {
          setAviso("Esses arquivos juntos ficaram grandes demais. Mande em duas mensagens.");
          break;
        }
        setAnexos((l) => [...l, a]);
      } catch {
        setAviso(`Não consegui abrir ${f.name || "a foto"}.`);
      }
    }
    setPreparando((n) => n - 1);
  }

  // Ditado. Normal: vai escrevendo na caixa, sem cortar nas pausas, e ele revisa e envia.
  // Mãos livres: envia sozinho quando ele para de falar.
  function ouvir() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setAviso("Este navegador não tem ditado. Use o Safari no iPhone ou o Chrome.");
      return;
    }
    pararDitado();
    pararFala();
    setAviso("");
    const r = new SR();
    const sozinha = maosLivresRef.current;
    const antes = sozinha ? "" : texto.trim();
    let dito = "";
    r.lang = "pt-BR";
    r.interimResults = true;
    r.continuous = !sozinha;
    r.onstart = () => recogRef.current === r && setOuvindo(true);
    r.onresult = (e) => {
      if (recogRef.current !== r) return;
      dito = [...e.results].map((x) => x[0].transcript.trim()).join(" ");
      setTexto([antes, dito].filter(Boolean).join(" "));
    };
    r.onerror = (e) => {
      if (recogRef.current === r && e.error !== "aborted") setAviso(ERROS_MIC[e.error] || "Não consegui usar o microfone. Tente de novo.");
    };
    r.onend = () => {
      if (recogRef.current !== r) return;
      recogRef.current = null;
      setOuvindo(false);
      if (sozinha && dito.trim()) enviarRef.current(dito);
    };
    recogRef.current = r;
    try {
      r.start();
    } catch {
      recogRef.current = null;
    }
  }
  const enviarRef = useRef(enviar);
  enviarRef.current = enviar; // o ditado termina depois: usa sempre a versão atual

  function pararDitado() {
    const r = recogRef.current;
    recogRef.current = null; // o que ainda chegar dele é ignorado
    r?.abort();
    setOuvindo(false);
  }

  function alternarMaosLivres() {
    const ligar = !maosLivres;
    if (ligar && ttsOn) liberarSom();
    maosLivresRef.current = ligar;
    setMaosLivres(ligar);
    if (ligar && !ocupado) ouvir();
    if (!ligar) pararDitado();
  }

  const guardarNoCofre = (t) => {
    levarAoCofre(t);
    setPartesDe(null);
    irPara("cofre");
  };
  const comecar = (frase) => {
    setTexto(frase);
    textoRef.current?.focus();
  };

  return (
    <div
      className="conversa"
      data-ocupado={ocupado || ouvindo || maosLivres || preparando > 0 || anexos.length > 0 || undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        anexar(e.dataTransfer.files);
      }}
    >
      <div className="mensagens">
        {mensagens.length === 0 && (
          <div className="tela-inicio">
            <button type="button" className={"capa " + estado} onClick={() => (falando ? pararFala() : cumprimentar())} aria-label="Ouvir a Bella">
              <BellaViva visual={visual} falando={falando} />
            </button>
            <div className="inicio-texto">
              <h1>Oi, Aedo. Do que você precisa?</h1>
              <div className="sugestoes">
                <button type="button" onClick={() => comecar("Faça um relatório médico com estas informações: ")}>
                  <Icone nome="relatorios" /> Relatório
                </button>
                <button type="button" onClick={() => comecar("Faça uma receita no padrão do Instituto Khouri: ")}>
                  <Icone nome="receita" /> Receita
                </button>
                <button type="button" onClick={() => comecar("Cadastre esta cirurgia: ")}>
                  <Icone nome="mais" /> Cirurgia
                </button>
              </div>
              <MeuDia hoje={isoDe(new Date())} tarefas={tarefas} contas={contas} concluir={concluir} irPara={irPara} />
            </div>
          </div>
        )}
        {mensagens.map((m, i) => (
          <Mensagem key={i} m={m} irPara={irPara} escolher={() => setPartesDe(m)} guardar={guardarNoCofre} />
        ))}
        {ocupado && (
          <div className="pensando" role="status">
            Bella está trabalhando. Se for um documento, pode levar um ou dois minutos.
          </div>
        )}
        <div ref={fimRef} />
      </div>

      {partesDe && (
        <EscolherPartes
          blocos={[{ texto: partesDe.text }]}
          tudo={mensagens.filter((m) => m.text).map((m) => ({ quem: m.role === "user" ? "Você" : "Bella", texto: m.text }))}
          fechar={() => setPartesDe(null)}
          guardar={guardarNoCofre}
        />
      )}

      <form
        className={"barra" + (ouvindo ? " ouvindo" : "")}
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
      >
        {aviso && <p className="barra-aviso" role="alert">{aviso}</p>}
        {(anexos.length > 0 || preparando > 0) && (
          <div className="anexos">
            {anexos.map((a) => (
              <div key={a.id} className="anexo">
                {a.mini ? <img src={a.mini} alt={a.nome || "Foto"} /> : <span><Icone nome="relatorios" /> {a.nome}</span>}
                <button type="button" onClick={() => setAnexos((l) => l.filter((x) => x.id !== a.id))} aria-label={`Tirar ${a.nome || "foto"}`}>
                  <Icone nome="fechar" tamanho={14} />
                </button>
              </div>
            ))}
            {preparando > 0 && <small>Abrindo…</small>}
          </div>
        )}
        <textarea
          ref={textoRef}
          rows={2}
          value={texto}
          onChange={(e) => {
            if (ouvindo) pararDitado(); // começou a corrigir à mão
            setTexto(e.target.value);
          }}
          onPaste={(e) => e.clipboardData.files.length && (e.preventDefault(), anexar(e.clipboardData.files))}
          onKeyDown={(e) => {
            // No computador, Enter envia e Shift+Enter pula linha. No celular, o Enter pula linha.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) {
              e.preventDefault();
              enviar();
            }
          }}
          aria-label="Mensagem para a Bella"
          placeholder={ouvindo ? "Pode falar, estou ouvindo" : "Escreva, dite ou mande fotos"}
        />
        <div className="barra-acoes">
          <button type="button" className="acao" onClick={() => arquivoRef.current?.click()}>
            <Icone nome="foto" /> Foto
          </button>
          <button type="button" className={"acao" + (ouvindo ? " gravando" : "")} onClick={() => (ouvindo ? pararDitado() : ouvir())} disabled={ocupado}>
            <Icone nome="mic" /> {ouvindo ? "Parar" : "Falar"}
          </button>
          <BotaoColar campo={textoRef} valor={texto} aoMudar={(t) => { if (ouvindo) pararDitado(); setTexto(t); }} className="icone-btn" soIcone />
          <span className="espaco" />
          <button
            type="button"
            className={"icone-btn" + (maosLivres ? " ligado" : "")}
            onClick={alternarMaosLivres}
            aria-pressed={maosLivres}
            aria-label="Mãos livres: ela ouve e responde sem tocar na tela"
            title="Mãos livres"
          >
            <Icone nome="voz" />
          </button>
          <button type="submit" className="enviar" disabled={(!texto.trim() && !anexos.length) || ocupado || preparando > 0} aria-label="Enviar">
            <Icone nome="enviar" />
          </button>
        </div>
        <input
          ref={arquivoRef}
          type="file"
          accept="image/*,application/pdf"
          multiple
          hidden
          onChange={(e) => {
            anexar(e.target.files);
            e.target.value = ""; // permite escolher o mesmo arquivo de novo
          }}
        />
      </form>
    </div>
  );
}

const ehImagem = (d) => /\.png$/i.test(d.nome);
const tipoArquivo = (nome) => ({ docx: "Word", pptx: "PowerPoint", png: "Imagem" })[nome.split(".").pop().toLowerCase()] || "PDF";

function Mensagem({ m, irPara, escolher, guardar }) {
  const fotos = m.anexos?.filter((a) => a.mini) || [];
  const outros = m.anexos?.filter((a) => !a.mini) || [];
  return (
    <div className={"balao " + m.role}>
      {m.foto && <img className="foto-msg" src={m.foto} alt="Foto enviada" />}
      {fotos.length > 0 && (
        <div className="fotos-msg">
          {fotos.map((a, i) => <img key={i} src={a.mini} alt="Foto enviada" />)}
        </div>
      )}
      {outros.map((a, i) => <div key={i} className="pdf-msg"><Icone nome="relatorios" tamanho={18} /> {a.nome || "Arquivo"}</div>)}
      {m.text && <div className="txt">{m.text}</div>}
      {m.documentos?.map((d) =>
        d.url ? (
          <a key={d.id} className="btn-documento" href={d.url} download>Baixar "{d.titulo}" (Word)</a>
        ) : (
          <div key={d.id} className="doc-cartao">
            {ehImagem(d) && <img className="doc-imagem" src={`/api/relatorios/arquivos/${d.id}`} alt={d.titulo} onClick={() => abrirArquivo(d)} />}
            <button type="button" className="doc-nome" onClick={() => abrirArquivo(d)}>
              {!ehImagem(d) && <Icone nome="relatorios" tamanho={28} />}
              <span>
                <strong>{d.nome.replace(/\.\w+$/, "")}</strong>
                <small>{tipoArquivo(d.nome)}, em Relatórios</small>
              </span>
            </button>
            <div className="doc-acoes">
              <button type="button" onClick={() => abrirArquivo(d)}>Abrir</button>
              <button type="button" onClick={() => abrirArquivo(d, true)}>Enviar</button>
              <button type="button" onClick={() => irPara("relatorios")}>Relatórios</button>
            </div>
          </div>
        )
      )}
      {m.tarefas?.map((t) => (
        <div key={"t" + t.id} className="chip-tarefa">
          Na agenda: {t.titulo}{t.data ? `, ${formatarData(t.data)}` : ""}{t.hora ? ` às ${t.hora}` : ""}
        </div>
      ))}
      {m.contas?.map((c) => (
        <div key={"c" + c.id} className="chip-tarefa chip-conta">
          Conta: {c.titulo}{c.valor != null ? `, ${Number(c.valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : ""}, vence {formatarData(c.vencimento)}
        </div>
      ))}
      {m.acoesWhatsApp?.map((a, j) => (
        <a
          key={j}
          className="btn-whatsapp"
          href={a.url}
          onClick={(e) => {
            // No computador não há WhatsApp instalado: evita erro de navegação.
            if (!/Mobi|iPhone|iPad|Android/i.test(navigator.userAgent)) {
              e.preventDefault();
              alert("Abrir WhatsApp só funciona no celular, com o app instalado.");
            }
          }}
        >
          Abrir WhatsApp ({a.conta}) para {a.contato}
        </a>
      ))}
      {m.cmot?.map((c, j) => (
        <div key={j} className="chip-tarefa chip-cmot">
          Instituto Khouri: {c.pacienteNome}, {c.procedimento}.{" "}
          {c.situacao === "alterada" ? "Cirurgia atualizada" : c.jaExistia ? "Pedido já existia" : c.situacao === "solicitada" ? "Pedido cadastrado" : "Cirurgia cadastrada como feita"}
          {c.fotos > 0 && `, ${c.fotos} ${c.fotos === 1 ? "foto guardada" : "fotos guardadas"}`}
        </div>
      ))}
      {m.memorias?.map((x) => <div key={x.id} className="chip-tarefa chip-memoria">Vou lembrar: {x.conteudo}</div>)}
      {m.modelos?.map((x) => <div key={x.id} className="chip-tarefa chip-memoria">Modelo salvo: {x.nome}</div>)}
      {m.fontes?.length > 0 && (
        <div className="fontes">
          Fontes: {m.fontes.map((f) => <a key={f.url} href={f.url} target="_blank" rel="noreferrer">{f.titulo}</a>)}
        </div>
      )}
      {m.text && (m.role === "assistant" || m.text.length > 60) && (
        <div className="msg-acoes">
          {m.role === "assistant" && (
            <button type="button" className="btn-ouvir" onClick={() => {
              liberarSom();
              falar(m.text);
            }}>
              <Icone nome="som" tamanho={16} /> Ouvir
            </button>
          )}
          <BotaoCopiar texto={m.text} />
          {dividir(m.text).length > 1
            ? <button type="button" className="btn-ouvir" onClick={escolher}><Icone nome="lista" tamanho={16} /> Escolher partes</button>
            : m.role === "assistant" && m.text.length > 60 && <button type="button" className="btn-ouvir" onClick={() => guardar(m.text)}><Icone nome="cofre" tamanho={16} /> Guardar no cofre</button>}
        </div>
      )}
    </div>
  );
}
