import { useEffect, useRef, useState } from "react";
import {
  cofreAnexarArquivo, cofreApagarArquivo, cofreApagarDeVez, cofreApagarNota, cofreAtualizarNota, cofreBaixarArquivo,
  cofreCriarNota, cofreDefinir, cofreLixeira, cofreListarArquivos, cofreListarNotas, cofreNovaRecuperacao, cofreRecuperar,
  cofreRestaurar, cofreStatus, cofreVerificar, cofreVersoes,
} from "./api.js";
import { prepararDocumento } from "./fotos.js";
import { criarZip } from "./zip.js";
import Icone from "./Icone.jsx";
import { BotaoColar, BotaoCopiar, EscolherPartes, dividir } from "./Trechos.jsx";

const PASTAS = [
  "🏥 Hospitais & Sistemas Médicos", "🏛️ Governo & Conselhos", "💰 Financeiro & Bancos", "📱 Apps & Tecnologia",
  "🔒 Acessos Físicos", "🛡️ Seguros & Apólices", "📜 Para minha família (em caso de necessidade)",
];
const CONDUTAS = "📋 Condutas & Protocolos";
const TIPOS_DOC = [
  "CNH", "RG ou Identidade", "CPF", "CRM (carteira)", "Passaporte", "Título de eleitor", "Certidão", "Diploma", "Certificado ou título",
  "Currículo", "Documento do carro", "Seguro", "Plano de saúde", "Imóvel", "Contrato", "Outro documento",
];
const VENCE = ["CNH", "CRM (carteira)", "Passaporte", "Documento do carro", "Seguro", "Plano de saúde", "Contrato"];
const OCIOSO_MS = 5 * 60 * 1000;

// Texto ainda não salvo: se ele trocar de aba no meio, está aqui ao voltar. Só na memória, nunca gravado no aparelho.
let rascunho = null;

// Texto vindo da conversa: abre como anotação nova depois do PIN. Se já há uma por salvar, entra no fim dela.
export function levarAoCofre(texto) {
  if (rascunho) rascunho = { ...rascunho, conteudo: [rascunho.conteudo, texto].filter(Boolean).join("\n\n") };
  else {
    const linha = texto.split("\n")[0].replace(/^[\s\-•*\d.)]+/, "").trim();
    rascunho = { titulo: linha.length > 60 ? linha.slice(0, 60).replace(/\s+\S*$/, "") + "…" : linha, conteudo: texto, categoria: "" };
  }
}

const semIcone = (c) => (/^\p{Extended_Pictographic}/u.test(c) ? c.slice(c.indexOf(" ") + 1) : c);
const icone = (c) => (/^\p{Extended_Pictographic}/u.test(c) ? c.slice(0, c.indexOf(" ")) : "📁");
const dataBR = (d) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
const hojeISO = () => new Intl.DateTimeFormat("en-CA").format(new Date());
const simples = (t) => (t || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const nomeSeguro = (t) => (t || "sem nome").replace(/[\\/:*?"<>|\n]+/g, " ").trim().slice(0, 80);

function validade(d) {
  if (!d) return null;
  const faltam = Math.round((Date.parse(d) - Date.parse(hojeISO())) / 864e5);
  if (faltam < 0) return { texto: `Venceu em ${dataBR(d)}`, alerta: true };
  if (faltam <= 60) return { texto: faltam ? `Vence em ${faltam} dia${faltam > 1 ? "s" : ""}` : "Vence hoje", alerta: true };
  return { texto: `Válido até ${dataBR(d)}` };
}

function paraBytes(base64) {
  const b = atob(base64);
  const r = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) r[i] = b.charCodeAt(i);
  return r;
}

async function buscarArquivo(pin, notaId, arquivo) {
  const { base64, tipoMime, nomeOriginal } = await cofreBaixarArquivo(pin, notaId, arquivo.id);
  return new File([paraBytes(base64)], nomeOriginal || "arquivo", { type: tipoMime || "application/octet-stream" });
}

async function entregar(files) {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
      return;
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

export default function Cofre() {
  const [estado, setEstado] = useState(null); // resposta do servidor: { configurado, recuperacao, ultimaCopia }
  const [pin, setPin] = useState("");
  const [notas, setNotas] = useState([]);
  const [codigo, setCodigo] = useState(""); // chave de recuperação recém-criada, para anotar
  const [falha, setFalha] = useState(false);

  const carregarEstado = () => cofreStatus().then((s) => { setEstado(s); setFalha(false); }).catch(() => setFalha(true));
  useEffect(() => { carregarEstado(); }, []);

  // Tranca sozinho se o app ficar mais de 5 minutos em segundo plano (menos com texto por salvar).
  useEffect(() => {
    if (!pin) return;
    let saiu = 0;
    const ver = () => {
      if (document.visibilityState === "hidden") saiu = Date.now();
      else if (saiu && Date.now() - saiu > OCIOSO_MS && !rascunho) trancar();
    };
    document.addEventListener("visibilitychange", ver);
    return () => document.removeEventListener("visibilitychange", ver);
  }, [pin]);

  async function abrir(p) {
    setNotas(await cofreListarNotas(p));
    setPin(p);
  }
  function trancar() {
    rascunho = null;
    setPin("");
    setNotas([]);
  }

  if (falha) return <div className="vazio"><p>Não consegui falar com o servidor.</p><button type="button" className="btn-secundario" onClick={carregarEstado}>Tentar de novo</button></div>;
  if (!estado) return <div className="vazio"><p>Abrindo…</p></div>;
  if (codigo) return <ChaveNova codigo={codigo} pronto={() => { setCodigo(""); carregarEstado(); }} />;
  if (!pin) return <Porta estado={estado} abrir={abrir} aoCriarChave={setCodigo} />;
  return <Aberto {...{ pin, setPin, notas, setNotas, estado, trancar, setCodigo }} recarregar={() => cofreListarNotas(pin).then(setNotas)} />;
}

function Porta({ estado, abrir, aoCriarChave }) {
  const [modo, setModo] = useState(estado.configurado ? "pin" : "criar"); // pin | criar | esqueci
  const [f, setF] = useState({ pin: "", confirma: "", codigo: "" });
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const digitos = (c) => ({
    type: "password", inputMode: "numeric", autoComplete: "off", value: f[c],
    onChange: (e) => { const v = e.target.value.replace(/\D/g, ""); setF((x) => ({ ...x, [c]: v })); },
  });

  async function enviar(e) {
    e.preventDefault();
    setErro("");
    if (modo !== "pin") {
      if (f.pin.length < 6) return setErro("O PIN precisa ter pelo menos 6 dígitos.");
      if (f.pin !== f.confirma) return setErro("Os PINs não são iguais.");
    }
    setIndo(true);
    try {
      if (modo === "pin") {
        if (!(await cofreVerificar(f.pin)).ok) throw new Error("PIN incorreto.");
        await abrir(f.pin);
      } else {
        const r = modo === "criar" ? await cofreDefinir(f.pin) : await cofreRecuperar(f.codigo, f.pin);
        await abrir(f.pin);
        aoCriarChave(r.codigo);
      }
    } catch (err) {
      setErro(err.message || "Não consegui abrir. Confira a internet.");
      setIndo(false);
    }
  }

  return (
    <div className="cofre-lock">
      <span className="cofre-marca"><Icone nome="cofre" tamanho={44} /></span>
      <h2>{{ pin: "Cofre", criar: "Criar seu cofre", esqueci: "Esqueci o PIN" }[modo]}</h2>
      <p className="dica">
        {{ pin: "Digite seu PIN para abrir.", criar: "Crie um PIN. Só você consegue abrir.", esqueci: "Cole a chave de recuperação que você guardou e escolha um PIN novo." }[modo]}
      </p>
      <form onSubmit={enviar} className="form-pin">
        {modo === "esqueci" && (
          <input className="campo-codigo" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" aria-label="Chave de recuperação" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={f.codigo} onChange={(e) => { const v = e.target.value; setF((x) => ({ ...x, codigo: v })); }} />
        )}
        <input {...digitos("pin")} placeholder={modo === "pin" ? "PIN" : "PIN novo (6 ou mais)"} aria-label="PIN" />
        {modo !== "pin" && <input {...digitos("confirma")} placeholder="Repita o PIN" aria-label="Repita o PIN" />}
        {erro && <div className="erro" role="alert">{erro}</div>}
        <button type="submit" className="btn-principal" disabled={indo || !f.pin}>{indo ? "Abrindo…" : modo === "criar" ? "Criar cofre" : "Abrir"}</button>
      </form>
      {modo === "pin" && estado.recuperacao && <button type="button" className="link-cofre" onClick={() => setModo("esqueci")}>Esqueci o PIN</button>}
      {modo === "esqueci" && <button type="button" className="link-cofre" onClick={() => setModo("pin")}>Voltar</button>}
    </div>
  );
}

function ChaveNova({ codigo, pronto }) {
  const [anotei, setAnotei] = useState(false);
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="cofre-lock cofre-chave">
      <h2>Sua chave de recuperação</h2>
      <p>Se um dia você esquecer o PIN, <strong>só este código abre o cofre</strong>. Guarde no aplicativo Senhas do iPhone, que abre com o seu rosto.</p>
      <p className="codigo" aria-label="Chave de recuperação">{codigo}</p>
      <button type="button" className="btn-secundario" onClick={() => navigator.clipboard.writeText(codigo).then(() => setCopiado(true)).catch(() => alert("Não consegui copiar. Toque e segure no código."))}>{copiado ? "Copiado" : "Copiar o código"}</button>
      <p className="dica">Não mande por WhatsApp nem e-mail. Ele não aparece de novo, mas com o PIN você cria outro quando quiser. Se você já tinha uma chave, a antiga deixou de valer.</p>
      <label className="marcar"><input type="checkbox" checked={anotei} onChange={(e) => setAnotei(e.target.checked)} /> Já guardei</label>
      <button type="button" className="btn-principal" disabled={!anotei} onClick={pronto}>Continuar</button>
    </div>
  );
}

function Aberto({ pin, setPin, notas, setNotas, estado, trancar, setCodigo, recarregar }) {
  const [parte, setParte] = useState("docs"); // docs | notas
  const [pasta, setPasta] = useState(null);
  const [busca, setBusca] = useState("");
  const [vendo, setVendo] = useState(null); // id
  const [editando, setEditando] = useState(rascunho); // { id?, ...campos }
  const [painel, setPainel] = useState(null); // opcoes | lixeira
  const [aviso, setAviso] = useState("");

  const aberta = notas.find((n) => n.id === vendo);
  const alvo = simples(busca.trim());
  const acha = (n) => [n.titulo, n.conteudo, n.categoria, n.tipo_doc].some((t) => simples(t).includes(alvo));
  const docs = notas.filter((n) => n.tipo_doc);
  const textos = notas.filter((n) => !n.tipo_doc);
  const contagem = {};
  for (const n of textos) contagem[n.categoria || "Outros"] = (contagem[n.categoria || "Outros"] || 0) + 1;
  const pastas = [...new Set([CONDUTAS, ...PASTAS, ...Object.keys(contagem)])];
  const pastaAbertaNome = pasta && semIcone(pasta);

  async function novaChave() {
    if (estado.recuperacao && !confirm("Criar uma chave nova? A que você guardou antes deixa de valer.")) return;
    try {
      setCodigo((await cofreNovaRecuperacao(pin)).codigo);
    } catch (e) {
      alert(e.message);
    }
  }
  async function trocarPin() {
    const novo = (prompt("PIN novo (6 números ou mais):") || "").replace(/\D/g, "");
    if (!novo) return;
    if (novo.length < 6) return alert("O PIN precisa ter pelo menos 6 dígitos.");
    if ((prompt("Digite o PIN novo de novo:") || "").replace(/\D/g, "") !== novo) return alert("Os PINs não são iguais. Nada foi trocado.");
    try {
      const r = await cofreDefinir(novo, pin);
      setPin(novo);
      setCodigo(r.codigo);
    } catch (e) {
      alert(e.message);
    }
  }
  async function exportarTudo() {
    if (!confirm("A cópia sai SEM cifra: quem tiver o arquivo consegue ler tudo, inclusive senhas. Guarde em lugar seguro e não mande por WhatsApp. Continuar?")) return;
    setPainel(null);
    try {
      const itens = [];
      const usados = new Set();
      const por = (nome, bytes) => {
        const ponto = nome.lastIndexOf(".");
        let n = nome;
        for (let i = 2; usados.has(n); i++) n = `${nome.slice(0, ponto)} (${i})${nome.slice(ponto)}`;
        usados.add(n);
        itens.push({ nome: n, bytes });
      };
      for (const [i, n] of notas.entries()) {
        setAviso(`Preparando a cópia: ${i + 1} de ${notas.length}…`);
        const dir = `${n.tipo_doc ? "Documentos" : nomeSeguro(semIcone(n.categoria || "Outros"))}/${nomeSeguro(n.titulo)}`;
        const arquivos = await cofreListarArquivos(pin, n.id);
        const texto = [n.titulo, n.tipo_doc, n.validade && `Validade: ${dataBR(n.validade)}`, "", n.conteudo].filter((x) => x != null && x !== false).join("\r\n");
        if (n.conteudo || n.validade || !arquivos.length) por(`${dir}.txt`, new TextEncoder().encode("\ufeff" + texto));
        for (const a of arquivos) por(`${dir}/${nomeSeguro(a.nome_original || "arquivo")}`, new Uint8Array(await (await buscarArquivo(pin, n.id, a)).arrayBuffer()));
      }
      setAviso("");
      setPainel({ pronto: new File([criarZip(itens)], `Cofre ${dataBR(hojeISO()).replace(/\//g, "-")}.zip`, { type: "application/zip" }), total: itens.length });
    } catch {
      setAviso("");
      alert("Não consegui montar a cópia inteira, então não entreguei nada pela metade. Confira a internet e tente de novo.");
    }
  }

  function salvou(n, novo) {
    rascunho = null;
    setEditando(null);
    setNotas((l) => (novo ? [...l, n] : l.map((x) => (x.id === n.id ? { ...x, ...n } : x))));
    setVendo(n.id);
  }

  if (editando) {
    return <FormNota {...{ pin, inicial: editando, pastas, salvou }} cancelar={() => { rascunho = null; setEditando(null); }} />;
  }
  if (aberta) {
    return (
      <VerNota key={aberta.id} pin={pin} nota={aberta} voltar={() => setVendo(null)} editar={() => setEditando(aberta)}
        mudou={(n) => setNotas((l) => l.map((x) => (x.id === n.id ? { ...x, ...n } : x)))}
        apagou={() => { setVendo(null); setNotas((l) => l.filter((x) => x.id !== aberta.id)); }} />
    );
  }
  if (painel === "lixeira") return <Lixeira pin={pin} voltar={() => { setPainel(null); recarregar(); }} />;

  const linha = (n) => {
    const v = validade(n.validade);
    return (
      <button key={n.id} type="button" className="cofre-linha" onClick={() => setVendo(n.id)}>
        <span className="cofre-linha-icone"><Icone nome={n.tipo_doc ? "relatorios" : "cofre"} /></span>
        <span className="cofre-linha-texto">
          <strong>{n.titulo}</strong>
          <small>{n.tipo_doc ? (n.tipo_doc === n.titulo ? "Documento" : n.tipo_doc) : semIcone(n.categoria || "Outros")}</small>
          {v && <small className={v.alerta ? "vencendo" : ""}>{v.texto}</small>}
        </span>
        <Icone nome="seta" tamanho={18} />
      </button>
    );
  };
  const pastaVisivel = pasta ? textos.filter((n) => (n.categoria || "Outros") === pasta) : [];

  return (
    <div className="cofre-aberto">
      <div className="rel-topo">
        <h1>Cofre</h1>
        <div className="cofre-botoes">
          <button type="button" className="icone-btn" onClick={() => setPainel("opcoes")} aria-label="Opções do cofre"><Icone nome="menu" /></button>
          <button type="button" className="btn-secundario compacto" onClick={trancar}>Trancar</button>
        </div>
      </div>
      <div className="cofre-rolagem">
        {aviso && <p className="info-backup" role="status">{aviso}</p>}
        {!estado.recuperacao && (
          <div className="aviso-lembrete">
            <span>Se esquecer o PIN, hoje não há como abrir. Crie sua chave de recuperação.</span>
            <button type="button" onClick={novaChave}>Criar</button>
          </div>
        )}
        {pin.length < 6 && <p className="dica cofre-margem">Seu PIN tem menos de 6 números. Para mais segurança, troque em Opções (os três pontinhos).</p>}
        <input className="busca-cofre" type="search" placeholder="Buscar em tudo" aria-label="Buscar no cofre" value={busca} onChange={(e) => setBusca(e.target.value)} />
        {alvo ? (
          <div className="cofre-lista">{notas.filter(acha).map(linha)}{!notas.some(acha) && <p className="vazio dica">Nada encontrado.</p>}</div>
        ) : (
          <>
            <div className="subabas">
              <button type="button" className={parte === "docs" ? "sel" : ""} onClick={() => { setParte("docs"); setPasta(null); }}>Documentos ({docs.length})</button>
              <button type="button" className={parte === "notas" ? "sel" : ""} onClick={() => setParte("notas")}>Anotações ({textos.length})</button>
            </div>
            {parte === "docs" && (
              <>
                <button type="button" className="btn-nova-nota" onClick={() => setEditando({ tipo_doc: "CNH", titulo: "", conteudo: "", validade: "" })}>Guardar documento</button>
                {docs.length ? (
                  <div className="cofre-lista">{[...docs].sort((a, b) => (a.validade || "9999").localeCompare(b.validade || "9999")).map(linha)}</div>
                ) : (
                  <div className="vazio"><p>Guarde aqui CNH, diplomas, currículo, documento do carro e seguros.</p><p className="dica">Com foto ou PDF. Se tiver validade, a Bella avisa antes de vencer.</p></div>
                )}
              </>
            )}
            {parte === "notas" && !pasta && (
              <>
                <button type="button" className="btn-nova-nota" onClick={() => setEditando({ titulo: "", conteudo: "", categoria: "" })}>Nova anotação</button>
                <div className="pastas-grade">
                  {pastas.map((c) => (
                    <button key={c} type="button" className="pasta" onClick={() => setPasta(c)}>
                      <span className="pasta-icone" aria-hidden="true">{icone(c)}</span>
                      <span className="pasta-nome">{semIcone(c)}</span>
                      {contagem[c] > 0 && <span className="pasta-conta">{contagem[c]}</span>}
                    </button>
                  ))}
                </div>
              </>
            )}
            {parte === "notas" && pasta && (
              <>
                <div className="cofre-pasta-topo">
                  <button type="button" className="voltar-pastas" onClick={() => setPasta(null)}>‹ Pastas</button>
                  <strong>{pastaAbertaNome}</strong>
                </div>
                <button type="button" className="btn-nova-nota" onClick={() => setEditando({ titulo: "", conteudo: "", categoria: pasta === "Outros" ? "" : pasta })}>Nova anotação aqui</button>
                <div className="cofre-lista">{pastaVisivel.map(linha)}{!pastaVisivel.length && <p className="vazio dica">Nada nesta pasta ainda.</p>}</div>
              </>
            )}
          </>
        )}
      </div>

      {painel === "opcoes" && (
        <Janela titulo="Opções do cofre" fechar={() => setPainel(null)}>
          <button type="button" className="btn-secundario" onClick={exportarTudo}>Exportar o cofre inteiro</button>
          <button type="button" className="btn-secundario" onClick={() => setPainel("lixeira")}>Lixeira</button>
          <button type="button" className="btn-secundario" onClick={trocarPin}>Trocar o PIN</button>
          <button type="button" className="btn-secundario" onClick={novaChave}>{estado.recuperacao ? "Criar nova chave de recuperação" : "Criar chave de recuperação"}</button>
          <p className="dica">
            {estado.ultimaCopia ? `Última cópia na nuvem: ${new Date(estado.ultimaCopia).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.` : "Ainda não há cópia na nuvem registrada."} As cópias saem cifradas.
          </p>
        </Janela>
      )}
      {painel?.pronto && (
        <Janela titulo="Cópia pronta" fechar={() => setPainel(null)}>
          <p>{painel.total} arquivo{painel.total === 1 ? "" : "s"}, {(painel.pronto.size / 1048576).toFixed(1).replace(".", ",")} MB. Escolha "Salvar em Arquivos" para guardar no iPhone.</p>
          <button type="button" className="btn-principal" onClick={() => entregar([painel.pronto])}>Salvar a cópia</button>
        </Janela>
      )}
    </div>
  );
}

function Janela({ titulo, fechar, children }) {
  return (
    <div className="modal-fundo" style={{ zIndex: 60 }} onClick={fechar}>
      <div className="modal-backup rel-modal" role="dialog" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <div className="modal-topo"><strong>{titulo}</strong><button type="button" className="fechar" onClick={fechar} aria-label="Fechar">✕</button></div>
        {children}
      </div>
    </div>
  );
}

function FormNota({ pin, inicial, pastas, salvou, cancelar }) {
  const doc = inicial.tipo_doc != null;
  const [f, setF] = useState({ titulo: "", conteudo: "", categoria: "", validade: "", ...Object.fromEntries(Object.entries(inicial).map(([k, v]) => [k, v ?? ""])) });
  const [arquivos, setArquivos] = useState(inicial.arquivos || []);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState("");
  const [recuperado] = useState(() => !!rascunho); // veio da conversa ou de antes: sair sem salvar perde texto
  const textoRef = useRef(null);
  const salvo = useRef(null); // já gravada, faltando só algum arquivo
  useEffect(() => { rascunho = { ...f, ...(doc ? {} : { tipo_doc: null }), arquivos }; }, [f, arquivos]);
  const campo = (c) => ({ value: f[c], onChange: (e) => { const v = e.target.value; setF((x) => ({ ...x, [c]: v })); } });
  const mudou = recuperado || ["titulo", "conteudo", "categoria", "validade"].some((c) => f[c] !== (inicial[c] ?? "")) || arquivos.length > 0;

  async function escolher(e) {
    const lista = Array.from(e.target.files || []);
    e.target.value = "";
    for (const a of lista) {
      try {
        const pronto = await prepararDocumento(a);
        setArquivos((l) => [...l, pronto]);
      } catch (err) {
        setErro(err.message);
      }
    }
  }
  async function salvar(e) {
    e.preventDefault();
    setErro("");
    const novaPasta = f.categoria === "+" ? (f.novaPasta || "").trim() : f.categoria;
    const dados = {
      titulo: f.titulo.trim() || (doc ? f.tipo_doc : ""), conteudo: f.conteudo.trim(), categoria: novaPasta || null,
      tipo_doc: doc ? f.tipo_doc : null, validade: doc ? f.validade || null : null,
    };
    try {
      setIndo("Salvando…");
      const id = f.id || salvo.current?.id;
      const n = id ? await cofreAtualizarNota(pin, id, dados) : await cofreCriarNota(pin, dados);
      const nota = { ...n, ...dados };
      salvo.current = nota;
      const faltam = [...arquivos];
      while (faltam.length) {
        setIndo(`Enviando arquivo, faltam ${faltam.length}…`);
        await cofreAnexarArquivo(pin, nota.id, faltam[0]);
        faltam.shift();
        setArquivos([...faltam]); // se a internet cair, só o que falta vai de novo
      }
      salvou(nota, !f.id);
    } catch (err) {
      setIndo("");
      setErro(`${err.message || "Não consegui salvar."} O que você escreveu continua aqui: toque em Salvar de novo.`);
    }
  }

  return (
    <form className="cofre-aberto" onSubmit={salvar}>
      <div className="rel-topo">
        <button type="button" className="voltar-pastas" disabled={!!indo} onClick={() => (!mudou || confirm("Sair sem salvar?")) && cancelar()}>‹ Voltar</button>
        <button type="submit" className="btn-principal compacto" disabled={!!indo || (!doc && !f.titulo.trim())}>Salvar</button>
      </div>
      <div className="cofre-rolagem cofre-form">
        {doc && (
          <label className="campo">Que documento é?
            <select {...campo("tipo_doc")}>{[...new Set([...TIPOS_DOC, f.tipo_doc])].map((t) => <option key={t}>{t}</option>)}</select>
          </label>
        )}
        <label className="campo">{doc ? "Nome (opcional)" : "Título"}<input {...campo("titulo")} placeholder={doc ? "Ex.: Seguro do Corolla" : "Ex.: Conduta pós-operatório de túnel do carpo"} /></label>
        {doc && (VENCE.includes(f.tipo_doc) || f.validade) && <label className="campo">Validade (a Bella avisa antes)<input type="date" {...campo("validade")} /></label>}
        {!doc && (
          <label className="campo">Pasta
            <select {...campo("categoria")}>
              <option value="">Outros</option>
              {pastas.filter((p) => p !== "Outros").map((p) => <option key={p} value={p}>{semIcone(p)}</option>)}
              <option value="+">Criar outra pasta…</option>
            </select>
          </label>
        )}
        {f.categoria === "+" && <label className="campo">Nome da pasta<input {...campo("novaPasta")} value={f.novaPasta || ""} /></label>}
        <label className="campo">{doc ? "Observações (número, apólice, telefone do seguro)" : "Texto"}<textarea ref={textoRef} rows={doc ? 4 : 14} {...campo("conteudo")} /></label>
        <div className="msg-acoes cofre-colar">
          <BotaoColar campo={textoRef} valor={f.conteudo} aoMudar={(t) => setF((x) => ({ ...x, conteudo: t }))} />
          {f.conteudo && <BotaoCopiar texto={f.conteudo} />}
        </div>
        {arquivos.map((a, i) => (
          <div key={i} className="cofre-arquivo"><span>{a.nomeOriginal}</span><button type="button" className="icone-btn" aria-label={`Tirar ${a.nomeOriginal}`} onClick={() => setArquivos(arquivos.filter((_, k) => k !== i))}><Icone nome="fechar" tamanho={18} /></button></div>
        ))}
        <label className="btn-secundario anexar">Adicionar foto ou PDF<input type="file" accept="image/*,.pdf" multiple hidden onChange={escolher} /></label>
        {indo && <p className="dica" role="status">{indo}</p>}
        {erro && <p className="erro" role="alert">{erro}</p>}
      </div>
    </form>
  );
}

function VerNota({ pin, nota, voltar, editar, apagou, mudou }) {
  const [arquivos, setArquivos] = useState(null); // [{ id, nome_original, tipo_mime, url?, file? }]
  const [versoes, setVersoes] = useState(null);
  const [partes, setPartes] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [grande, setGrande] = useState(null);
  const urls = useRef([]);
  const v = validade(nota.validade);

  async function carregar() {
    setErro("");
    try {
      const lista = await cofreListarArquivos(pin, nota.id);
      setArquivos(lista);
      for (const a of lista) {
        const file = await buscarArquivo(pin, nota.id, a); // já fica pronto: o iPhone só deixa enviar logo após o toque
        const url = URL.createObjectURL(file);
        urls.current.push(url);
        setArquivos((l) => l.map((x) => (x.id === a.id ? { ...x, file, url } : x)));
      }
    } catch {
      setErro("Não consegui carregar os arquivos. Eles continuam guardados; confira a internet.");
    }
  }
  useEffect(() => {
    carregar();
    return () => urls.current.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  async function anexar(e) {
    const lista = Array.from(e.target.files || []);
    e.target.value = "";
    setEnviando(true);
    const falhas = [];
    for (const a of lista) {
      try {
        await cofreAnexarArquivo(pin, nota.id, await prepararDocumento(a));
      } catch (err) {
        falhas.push(`${a.name}: ${err.message}`);
      }
    }
    await carregar();
    setEnviando(false);
    if (falhas.length) setErro(`Não consegui guardar: ${falhas.join("; ")}`);
  }
  const tentar = (fn) => async () => { try { await fn(); } catch (e) { setErro(e.message || "Não consegui agora. Tente de novo."); } };
  const apagarNota = tentar(async () => {
    if (!confirm(`Mandar "${nota.titulo}" para a lixeira? Dá para recuperar depois.`)) return;
    await cofreApagarNota(pin, nota.id);
    apagou();
  });
  const todos = arquivos?.length > 0 && arquivos.every((a) => a.file);

  return (
    <div className="cofre-aberto">
      <div className="rel-topo">
        <button type="button" className="voltar-pastas" onClick={voltar}>‹ Voltar</button>
        {!nota.defeito && <button type="button" className="btn-secundario compacto" onClick={editar}>Editar</button>}
      </div>
      <div className="cofre-rolagem cofre-ver">
        <h2>{nota.titulo}</h2>
        <p className="dica">{nota.tipo_doc || semIcone(nota.categoria || "Outros")}{v && <span className={v.alerta ? "vencendo" : ""}> · {v.texto}</span>}</p>
        {nota.defeito && <p className="erro">Esta anotação não abriu. Não apague: ela pode ser recuperada das cópias.</p>}
        {nota.conteudo && <div className="cofre-texto">{nota.conteudo}</div>}
        {(arquivos || []).map((a) => (
          <figure key={a.id} className="cofre-figura">
            {a.url && /^image\//.test(a.tipo_mime || "") && <button type="button" className="cofre-foto" onClick={() => setGrande(a)} aria-label={`Ver ${a.nome_original} grande`}><img src={a.url} alt={a.nome_original || "Foto"} /></button>}
            <figcaption>
              <span>{a.nome_original || "Arquivo"}{!a.file && " (abrindo…)"}</span>
              {a.url && !/^image\//.test(a.tipo_mime || "") && <button type="button" className="link-cofre" onClick={() => window.open(a.url, "_blank") || entregar([a.file])}>Abrir</button>}
              <button type="button" className="icone-btn" disabled={!a.file} onClick={() => entregar([a.file])} aria-label={`Enviar ou salvar ${a.nome_original}`}><Icone nome="compartilhar" tamanho={20} /></button>
              <button type="button" className="icone-btn" aria-label={`Apagar ${a.nome_original}`} onClick={tentar(async () => {
                if (!confirm("Mandar este arquivo para a lixeira? Dá para recuperar depois.")) return;
                await cofreApagarArquivo(pin, nota.id, a.id);
                setArquivos((l) => l.filter((x) => x.id !== a.id));
              })}><Icone nome="lixo" tamanho={20} /></button>
            </figcaption>
          </figure>
        ))}
        {erro && <p className="erro" role="alert">{erro}</p>}
        <div className="cofre-acoes">
          {todos && arquivos.length > 1 && <button type="button" className="btn-principal" onClick={() => entregar(arquivos.map((a) => a.file))}>Enviar todos os arquivos</button>}
          {nota.conteudo && <BotaoCopiar texto={nota.conteudo} className="btn-secundario" rotulo="Copiar o texto" />}
          {dividir(nota.conteudo).length > 1 && <button type="button" className="btn-secundario" onClick={() => setPartes(true)}>Copiar só uma parte</button>}
          <label className="btn-secundario anexar">{enviando ? "Guardando…" : "Adicionar foto ou PDF"}<input type="file" accept="image/*,.pdf" multiple hidden disabled={enviando} onChange={anexar} /></label>
          {!nota.defeito && <button type="button" className="link-cofre" onClick={tentar(async () => setVersoes(await cofreVersoes(pin, nota.id)))}>Versões anteriores</button>}
          <button type="button" className="link-cofre perigo" onClick={apagarNota}>Apagar</button>
        </div>
      </div>
      {grande && <button type="button" className="cofre-grande" onClick={() => setGrande(null)} aria-label="Fechar foto"><img src={grande.url} alt={grande.nome_original || "Foto"} /></button>}
      {partes && <EscolherPartes blocos={[{ texto: nota.conteudo }]} fechar={() => setPartes(false)} />}
      {versoes && (
        <Janela titulo="Versões anteriores" fechar={() => setVersoes(null)}>
          {!versoes.length && <p className="dica">Você ainda não mudou esta anotação. Quando mudar, o texto de antes fica guardado aqui.</p>}
          {versoes.map((x) => (
            <div key={x.id} className="cofre-versao">
              <strong>{new Date(x.criado_em.replace(" ", "T") + "Z").toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</strong>
              <div className="cofre-texto">{x.titulo}{x.conteudo ? `\n${x.conteudo}` : ""}</div>
              {!x.defeito && <button type="button" className="btn-secundario" onClick={tentar(async () => {
                const dados = { titulo: x.titulo, conteudo: x.conteudo, categoria: x.categoria, tipo_doc: nota.tipo_doc, validade: nota.validade };
                mudou(await cofreAtualizarNota(pin, nota.id, dados));
                setVersoes(null);
              })}>Voltar para esta</button>}
            </div>
          ))}
        </Janela>
      )}
    </div>
  );
}

function Lixeira({ pin, voltar }) {
  const [itens, setItens] = useState(null);
  const [erro, setErro] = useState("");
  const carregar = () => cofreLixeira(pin)
    .then((r) => setItens([
      ...r.notas.map((n) => ({ tipo: "notas", id: n.id, nome: n.titulo, em: n.apagada_em })),
      ...r.arquivos.map((a) => ({ tipo: "arquivos", id: a.id, nome: a.nome_original || "Arquivo", em: a.apagado_em })),
    ]))
    .catch(() => setErro("Não consegui abrir a lixeira. Tente de novo."));
  useEffect(() => { carregar(); }, []);
  const fazer = (fn) => fn().then(carregar).catch((e) => setErro(e.message));
  return (
    <div className="cofre-aberto">
      <div className="rel-topo"><button type="button" className="voltar-pastas" onClick={voltar}>‹ Voltar</button><h1>Lixeira</h1></div>
      <div className="cofre-rolagem">
        <p className="dica cofre-margem">O que você apaga fica aqui até você apagar de vez.</p>
        {erro && <p className="erro cofre-margem" role="alert">{erro}</p>}
        {itens && !itens.length && <p className="vazio dica">A lixeira está vazia.</p>}
        <div className="cofre-lista">
          {(itens || []).map((x) => (
            <div key={x.tipo + x.id} className="cofre-linha">
              <span className="cofre-linha-texto"><strong>{x.nome}</strong><small>{x.tipo === "notas" ? "Anotação ou documento" : "Arquivo"}, apagado em {new Date(x.em.replace(" ", "T") + "Z").toLocaleDateString("pt-BR")}</small></span>
              <button type="button" className="btn-secundario compacto" onClick={() => fazer(() => cofreRestaurar(pin, x.tipo, x.id))}>Recuperar</button>
              <button type="button" className="icone-btn perigo" aria-label={`Apagar ${x.nome} de vez`} onClick={() => confirm(`Apagar "${x.nome}" DE VEZ? Isso não tem volta.`) && fazer(() => cofreApagarDeVez(pin, x.tipo, x.id))}><Icone nome="lixo" tamanho={20} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
