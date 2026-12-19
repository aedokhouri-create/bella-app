// Cofre pessoal: área secreta protegida por PIN, com criptografia de verdade.
//
// Como funciona a segurança:
// - O PIN nunca é guardado em texto puro — só um hash (scrypt) para conferir.
// - O conteúdo das notas (título + senha/detalhes) é criptografado (AES-256-GCM)
//   com uma chave derivada do seu PIN. Sem o PIN certo, ninguém lê nada — nem
//   olhando direto no arquivo do banco de dados.
// - Se você trocar o PIN, todas as notas são descriptografadas com o PIN antigo
//   e recriptografadas com o novo numa operação só: ou troca tudo, ou nada muda.
import { Router } from "express";
import crypto from "node:crypto";
import {
  default as db,
  getConfig,
  setConfig,
  buscarNota,
  moverNotaLixeira,
  restaurarNota,
  guardarVersao,
  listarVersoes,
  listarTodasVersoes,
  atualizarVersao,
  moverArquivoLixeira,
  restaurarArquivo,
  listarArquivosLixeira,
  listarNotas,
  criarNota,
  atualizarNota,
  apagarNota,
  listarArquivosNota,
  criarArquivoNota,
  buscarArquivo,
  apagarArquivo,
  listarTodosArquivosComDados,
  atualizarDadosArquivo,
} from "../db.js";
import { derivarChave, criptografar, criptografarArquivo, descriptografar, estaCriptografado } from "../crypto.js";
import { nuvemAtiva } from "../backupBanco.js";

const router = Router();
const CHAVE_PIN = "cofre_pin";
const CHAVE_RECUPERACAO = "cofre_recuperacao";
// PINs novos (ou trocados) precisam de 6 dígitos; um PIN antigo de 4 continua
// abrindo até ser trocado.
const PIN_MINIMO = 6;

// Trava contra tentativa e erro: 5 PINs errados bloqueiam o cofre por 15 minutos.
// Sem isso, um PIN de 4 dígitos (10 mil combinações) caía em poucos minutos.
const TENTATIVAS_MAX = 5;
const BLOQUEIO_MS = 15 * 60 * 1000;
const falhasPin = { n: 0, ultima: 0 };

function minutosBloqueado() {
  if (falhasPin.n < TENTATIVAS_MAX) return 0;
  const resta = falhasPin.ultima + BLOQUEIO_MS - Date.now();
  if (resta <= 0) {
    falhasPin.n = 0;
    return 0;
  }
  return Math.ceil(resta / 60000);
}

// Confere o PIN contando os erros. Devolve null se der certo, ou a resposta de erro.
function checarPin(pin) {
  const minutos = minutosBloqueado();
  if (minutos > 0) {
    return { status: 429, erro: `Muitos PINs errados. O cofre abre de novo em ${minutos} minuto(s).` };
  }
  if (conferePin(pin, getConfig(CHAVE_PIN))) {
    falhasPin.n = 0;
    return null;
  }
  const agora = Date.now();
  if (agora - falhasPin.ultima > BLOQUEIO_MS) falhasPin.n = 0;
  falhasPin.n++;
  falhasPin.ultima = agora;
  return { status: 401, erro: "PIN inválido." };
}

function hashVerificacao(pin, salt) {
  return crypto.scryptSync(String(pin), `${salt}:verify`, 32).toString("hex");
}
function conferePin(pin, armazenado) {
  if (!armazenado || !pin) return false;
  const [salt, h] = armazenado.split(":");
  const h2 = hashVerificacao(pin, salt);
  try {
    return crypto.timingSafeEqual(Buffer.from(h, "hex"), Buffer.from(h2, "hex"));
  } catch {
    return false;
  }
}
function saltArmazenado(armazenado) {
  return armazenado.split(":")[0];
}
function chaveAtual(pin) {
  const armazenado = getConfig(CHAVE_PIN);
  const salt = saltArmazenado(armazenado);
  return derivarChave(pin, salt, "enc");
}

// Middleware: exige PIN válido no cabeçalho para acessar as notas.
function exigePin(req, res, next) {
  const pin = req.get("x-cofre-pin");
  const falha = checarPin(pin);
  if (falha) return res.status(falha.status).json({ erro: falha.erro });
  req.cofrePin = pin;
  next();
}

// O cofre já tem PIN definido?
router.get("/status", (req, res) => {
  res.json({
    configurado: !!getConfig(CHAVE_PIN),
    recuperacao: !!getConfig(CHAVE_RECUPERACAO),
    ultimaCopia: nuvemAtiva() ? getConfig("backup_nuvem_ultimo") || null : null,
  });
});

/* Chave de recuperação: um código longo que só ele tem, no papel. O servidor guarda o
   PIN cifrado com esse código, então quem olhar o banco não consegue abrir nada. */
const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/I/L
const limparCodigo = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function criarRecuperacao(pin) {
  const codigo = Array.from({ length: 20 }, () => LETRAS[crypto.randomInt(LETRAS.length)]).join("");
  const salt = crypto.randomBytes(16).toString("hex");
  setConfig(CHAVE_RECUPERACAO, JSON.stringify({ salt, pin: criptografar(derivarChave(codigo, salt, "recuperar"), pin) }));
  return codigo.match(/.{5}/g).join("-");
}

// Passa tudo da chave antiga para a nova de uma vez só: ou muda tudo, ou não muda nada.
// Se uma única anotação não abrir, para antes de mexer.
const trocarChave = db.transaction((chaveAntiga, pinNovo) => {
  const salt = crypto.randomBytes(16).toString("hex");
  const chaveNova = derivarChave(pinNovo, salt, "enc");
  const recifrar = (valor) => {
    if (estaCriptografado(valor) && !chaveAntiga) throw new Error("anotação cifrada sem PIN");
    const claro = estaCriptografado(valor) ? descriptografar(chaveAntiga, valor) : valor;
    const novo = criptografar(chaveNova, claro);
    if (claro && descriptografar(chaveNova, novo) !== claro) throw new Error("conferência falhou");
    return novo;
  };
  for (const n of listarNotas()) atualizarNota(n.id, { titulo: recifrar(n.titulo), conteudo: recifrar(n.conteudo) });
  for (const v of listarTodasVersoes()) atualizarVersao(v.id, { titulo: recifrar(v.titulo), conteudo: recifrar(v.conteudo) });
  for (const a of listarTodosArquivosComDados()) {
    const claro = descriptografar(chaveAntiga, a.dados);
    const novo = criptografarArquivo(chaveNova, claro);
    if (Buffer.compare(Buffer.from(descriptografar(chaveNova, novo), "base64"), Buffer.from(claro, "base64"))) throw new Error("conferência falhou");
    atualizarDadosArquivo(a.id, novo);
  }
  setConfig(CHAVE_PIN, `${salt}:${hashVerificacao(pinNovo, salt)}`);
  return criarRecuperacao(pinNovo); // a chave de recuperação antiga guardava o PIN antigo
});

function trocarEResponder(res, chaveAntiga, pinNovo) {
  try {
    res.json({ ok: true, codigo: trocarChave(chaveAntiga, String(pinNovo)) });
  } catch (erro) {
    console.error("[cofre] troca de PIN cancelada, nada mudou:", erro.message);
    res.status(500).json({ erro: "Não consegui trocar o PIN. Nada foi alterado: o PIN de antes continua valendo." });
  }
}
const pinCurto = (pin, res) => {
  if (/^\d+$/.test(String(pin || "")) && String(pin).length >= PIN_MINIMO) return false;
  res.status(400).json({ erro: `O PIN precisa ter pelo menos ${PIN_MINIMO} dígitos.` });
  return true;
};

// Define o PIN (primeira vez) ou troca (exige o PIN atual).
router.post("/definir", (req, res) => {
  const { pin, pinAtual } = req.body || {};
  if (pinCurto(pin, res)) return;
  if (!getConfig(CHAVE_PIN)) return trocarEResponder(res, null, pin);
  const falha = checarPin(pinAtual);
  if (falha) return res.status(falha.status).json({ erro: falha.status === 401 ? "PIN atual incorreto." : falha.erro });
  trocarEResponder(res, chaveAtual(pinAtual), pin);
});

// Cria (ou troca) a chave de recuperação. O código só aparece nesta hora.
router.post("/recuperacao", exigePin, (req, res) => res.json({ codigo: criarRecuperacao(req.cofrePin) }));

// Esqueceu o PIN: com o código, escolhe um novo. Conta nas mesmas 5 tentativas.
router.post("/recuperar", (req, res) => {
  const { codigo, pin } = req.body || {};
  if (pinCurto(pin, res)) return;
  const guardado = getConfig(CHAVE_RECUPERACAO);
  if (!guardado) return res.status(400).json({ erro: "Este cofre ainda não tem chave de recuperação." });
  let pinAntigo = null;
  if (!minutosBloqueado()) {
    try {
      const { salt, pin: cifrado } = JSON.parse(guardado);
      pinAntigo = descriptografar(derivarChave(limparCodigo(codigo), salt, "recuperar"), cifrado);
    } catch {
      /* código errado */
    }
  }
  const falha = checarPin(pinAntigo);
  if (falha) return res.status(falha.status).json({ erro: falha.status === 401 ? "Código incorreto. Confira letra por letra." : falha.erro });
  trocarEResponder(res, chaveAtual(pinAntigo), pin);
});

// Verifica o PIN (para desbloquear).
router.post("/verificar", (req, res) => {
  const { pin } = req.body || {};
  const falha = checarPin(pin);
  if (falha?.status === 429) return res.status(429).json({ erro: falha.erro });
  res.json({ ok: !falha });
});

// Uma anotação com defeito não pode impedir de ver as outras.
function abrirNota(chave, n) {
  try {
    return { ...n, titulo: descriptografar(chave, n.titulo), conteudo: descriptografar(chave, n.conteudo) };
  } catch {
    return { ...n, titulo: "Anotação que não abriu", conteudo: null, defeito: true };
  }
}

// Notas (protegidas por PIN e criptografadas em repouso).
router.get("/notas", exigePin, (req, res) => {
  const chave = chaveAtual(req.cofrePin);
  const notas = listarNotas().filter((n) => !n.apagada_em).map((n) => abrirNota(chave, n));
  notas.sort((a, b) => {
    const ca = a.categoria || "";
    const cb = b.categoria || "";
    if (ca !== cb) return ca.localeCompare(cb, "pt-BR");
    return (a.titulo || "").localeCompare(b.titulo || "", "pt-BR");
  });
  res.json(notas);
});

// Campos de documento: só aceita data de verdade.
const camposDoc = ({ tipo_doc, validade } = {}) => ({
  tipo_doc: tipo_doc ? String(tipo_doc).slice(0, 60) : null,
  validade: tipo_doc && /^\d{4}-\d{2}-\d{2}$/.test(validade || "") ? validade : null,
});

router.post("/notas", exigePin, (req, res) => {
  const { titulo, conteudo, categoria } = req.body || {};
  const doc = camposDoc(req.body);
  if (!titulo || !titulo.trim()) return res.status(400).json({ erro: "O título é obrigatório." });
  const chave = chaveAtual(req.cofrePin);
  const nota = criarNota({
    titulo: criptografar(chave, titulo),
    conteudo: criptografar(chave, conteudo),
    categoria: categoria || null,
    ...doc,
  });
  res.status(201).json({ ...nota, titulo, conteudo: conteudo || null });
});

router.put("/notas/:id", exigePin, (req, res) => {
  const { titulo, conteudo, categoria } = req.body || {};
  if (!titulo || !titulo.trim()) return res.status(400).json({ erro: "O título é obrigatório." });
  const chave = chaveAtual(req.cofrePin);
  const id = Number(req.params.id);
  const doc = camposDoc(req.body);
  const antes = buscarNota(id);
  if (!antes || antes.apagada_em) return res.status(404).json({ erro: "Anotação não encontrada." });
  const aberta = abrirNota(chave, antes);
  if (aberta.defeito) return res.status(409).json({ erro: "Esta anotação não abriu, então não vou gravar por cima dela." });
  if (aberta.titulo !== titulo || (aberta.conteudo || "") !== (conteudo || "") || (antes.categoria || "") !== (categoria || "")) {
    db.transaction(() => {
      guardarVersao(antes);
      atualizarNota(id, { titulo: criptografar(chave, titulo), conteudo: criptografar(chave, conteudo) || null, categoria: categoria || null });
    })();
  }
  atualizarNota(id, doc);
  res.json({ id, titulo, conteudo: conteudo || null, categoria: categoria || null, ...doc });
});

router.delete("/notas/:id", exigePin, (req, res) => {
  moverNotaLixeira(Number(req.params.id));
  res.status(204).end();
});

router.get("/notas/:id/versoes", exigePin, (req, res) => {
  const chave = chaveAtual(req.cofrePin);
  res.json(listarVersoes(Number(req.params.id)).map((v) => abrirNota(chave, v)));
});

// Lixeira: fica tudo lá até ele mandar apagar de vez.
router.get("/lixeira", exigePin, (req, res) => {
  const chave = chaveAtual(req.cofrePin);
  res.json({
    notas: listarNotas().filter((n) => n.apagada_em).map((n) => abrirNota(chave, n)),
    arquivos: listarArquivosLixeira(),
  });
});
router.post("/lixeira/:tipo/:id/restaurar", exigePin, (req, res) => {
  const fn = { notas: restaurarNota, arquivos: restaurarArquivo }[req.params.tipo];
  if (!fn?.(Number(req.params.id))) return res.status(404).json({ erro: "Não achei esse item." });
  res.json({ ok: true });
});
router.delete("/lixeira/:tipo/:id", exigePin, (req, res) => {
  const fn = { notas: apagarNota, arquivos: apagarArquivo }[req.params.tipo];
  if (!fn?.(Number(req.params.id))) return res.status(404).json({ erro: "Não achei esse item na lixeira." });
  res.status(204).end();
});

// Arquivos anexados a uma nota (fotos de apólice, documentos etc.) — mesma
// criptografia das senhas, sem PIN certo ninguém abre.
router.get("/notas/:id/arquivos", exigePin, (req, res) => {
  res.json(listarArquivosNota(Number(req.params.id)));
});

router.post("/notas/:id/arquivos", exigePin, (req, res) => {
  const { nomeOriginal, tipoMime, base64 } = req.body || {};
  if (!base64) return res.status(400).json({ erro: "Arquivo vazio." });
  const nota = buscarNota(Number(req.params.id));
  if (!nota || nota.apagada_em) return res.status(404).json({ erro: "Anotação não encontrada." });
  const chave = chaveAtual(req.cofrePin);
  const arquivo = criarArquivoNota({
    notaId: Number(req.params.id),
    nomeOriginal,
    tipoMime,
    dados: criptografarArquivo(chave, base64),
  });
  res.status(201).json(arquivo);
});

router.get("/notas/:id/arquivos/:arquivoId/conteudo", exigePin, (req, res) => {
  const arquivo = buscarArquivo(Number(req.params.arquivoId));
  if (!arquivo || arquivo.nota_id !== Number(req.params.id)) {
    return res.status(404).json({ erro: "Arquivo não encontrado." });
  }
  const chave = chaveAtual(req.cofrePin);
  res.json({
    nomeOriginal: arquivo.nome_original,
    tipoMime: arquivo.tipo_mime,
    base64: descriptografar(chave, arquivo.dados),
  });
});

router.delete("/notas/:id/arquivos/:arquivoId", exigePin, (req, res) => {
  moverArquivoLixeira(Number(req.params.arquivoId));
  res.status(204).end();
});

export default router;
