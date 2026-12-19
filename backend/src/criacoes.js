// Criações da Bella fora dos documentos médicos: artes (cartão, convite, post), aulas em
// PowerPoint e textos (carta, prova, tradução, resumo). Ficam na aba Relatórios, com as
// mesmas cópias no Drive e no Backblaze, e guardam o original para ela poder corrigir depois.
import db from "./db.js";
import { montarArte } from "./arte.js";
import { montarAula } from "./aula.js";
import { montarTexto } from "./texto.js";
import { buscarRelatorio, criarRelatorio, atualizarRelatorio, guardarArquivo } from "./relatorios.js";

db.exec(`
  CREATE TABLE IF NOT EXISTS criacoes (
    relatorio_id INTEGER PRIMARY KEY REFERENCES relatorios(id) ON DELETE CASCADE,
    ferramenta TEXT NOT NULL,
    dados TEXT NOT NULL,
    atualizado_em TEXT DEFAULT (datetime('now'))
  );
`);

const corrigir = {
  type: "integer",
  description: "Só para CORRIGIR algo já entregue numa mensagem anterior: o id. Veja antes com ver_criacao.",
};
const nome = { type: "string", description: "Nome curto e claro do arquivo, ex.: 'Cartão de Natal 2026'" };

export const FERRAMENTAS_CRIACAO = [
  {
    name: "criar_arte",
    description:
      "Cria uma arte de verdade (imagem PNG ou PDF): cartão de Natal ou aniversário, convite, post ou story de Instagram, " +
      "aviso, certificado, capa, esquema didático. Você desenha em SVG e recebe a imagem pronta para conferir com os " +
      "próprios olhos: se houver texto cortado, sobreposto, pequeno ou torto, ou se não estiver bonita, chame de novo com o " +
      "mesmo nome e o SVG corrigido (só a última versão é entregue).\n" +
      "Capriche como um designer: uma ideia visual clara, fundo com cor ou degradê, ornamentos desenhados com detalhe " +
      "(formas, degradês, sombras, transparência), hierarquia de texto, margens de pelo menos 6% e respiro. Nada de " +
      "desenho tosco de pessoas.\n" +
      "Regras do SVG: use o viewBox do formato escolhido; o texto não quebra sozinho, então divida em <tspan x dy>. " +
      "Fontes que existem (só estas): 'Great Vibes' (manuscrita), 'Playfair Display' (400, 400 itálico, 700), 'Montserrat' " +
      "(400, 600, 700). Sem emoji, sem foreignObject, sem animação, sem link externo.\n" +
      "Imagens: <image href=\"logo\"> é o logo do Instituto Khouri colorido (azul e cinza, para fundo claro), " +
      "<image href=\"logo-branca\"> é o mesmo em branco (para fundo escuro); proporção 600x405, nunca redesenhe o logo. " +
      "<image href=\"foto:1\"> usa a 1ª foto anexada nesta conversa, foto:2 a 2ª etc. Logo só em coisas do Instituto ou se ele pedir. " +
      "Divulgação médica segue o CFM: sem promessa de resultado, sem antes e depois editado, sem identificar paciente.",
    input_schema: {
      type: "object",
      properties: {
        nome,
        formato: {
          type: "string",
          enum: ["quadrado", "vertical", "story", "horizontal", "a4"],
          description: "quadrado 1080x1080 (WhatsApp), vertical 1080x1350 (post), story 1080x1920, horizontal 1600x900, a4 1240x1754 (impressão)",
        },
        svg: { type: "string", description: "O SVG completo, com o viewBox do formato" },
        arquivo: { type: "string", enum: ["png", "pdf"], description: "png (padrão, para WhatsApp e Instagram) ou pdf (imprimir)" },
        corrigir_id: corrigir,
      },
      required: ["nome", "formato", "svg"],
    },
  },
  {
    name: "criar_aula",
    description:
      "Cria uma aula ou apresentação em PowerPoint (.pptx), no visual do Instituto Khouri, que ele pode editar. " +
      "Monte como um bom professor: capa automática, objetivos, desenvolvimento com uma ideia por slide, casos ou perguntas, " +
      "mensagens finais e referências. Até 6 tópicos curtos por slide (no máximo umas 14 palavras cada); o que ele vai FALAR " +
      "vai em notas. Só cite referência que você conferiu (pesquise na internet ou use o artigo que ele mandou).",
    input_schema: {
      type: "object",
      properties: {
        nome,
        titulo: { type: "string" },
        subtitulo: { type: "string", description: "Evento, turma ou data, se houver" },
        slides: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tipo: { type: "string", enum: ["topicos", "secao", "duas_colunas", "tabela", "foto", "destaque", "referencias"] },
              titulo: { type: "string" },
              topicos: { type: "array", items: { type: "string" }, description: "Para topicos, foto e referencias" },
              texto: { type: "string", description: "Para secao (subtítulo) e destaque (a frase grande)" },
              colunas: {
                type: "array",
                description: "duas_colunas: exatamente 2",
                items: { type: "object", properties: { titulo: { type: "string" }, topicos: { type: "array", items: { type: "string" } } }, required: ["topicos"] },
              },
              linhas: { type: "array", description: "tabela: a 1ª linha é o cabeçalho; até 8 linhas e 5 colunas", items: { type: "array", items: { type: "string" } } },
              foto: { type: "integer", description: "foto: número da foto anexada na conversa (1 = primeira)" },
              notas: { type: "string", description: "O que ele fala neste slide" },
            },
            required: ["tipo", "titulo"],
          },
        },
        corrigir_id: corrigir,
      },
      required: ["nome", "titulo", "slides"],
    },
  },
  {
    name: "criar_texto",
    description:
      "Cria um documento de texto em PDF ou Word que NÃO seja documento médico de paciente: carta, comunicado, contrato, " +
      "prova com questões, roteiro, protocolo, tradução de artigo, resumo de artigo, material de estudo. Para relatório, laudo, " +
      "glosa, orçamento ou atestado use gerar_documento.\n" +
      "Prova: questões numeradas, alternativas a) a e), espaço para nome e data; gabarito comentado em outra página (quebra " +
      "de página) ou em outro arquivo, se ele pedir. Tradução: completa e fiel, sem pular trecho; se for longa demais para uma " +
      "vez, faça em partes e avise. Resumo de artigo: referência, pergunta, método, resultados com os números, limitações e o " +
      "que muda na prática. Nunca invente número, autor ou referência.",
    input_schema: {
      type: "object",
      properties: {
        nome,
        tipo: { type: "string", description: "Carta, Prova, Tradução, Resumo de artigo, Contrato, Comunicado, Protocolo..." },
        titulo: { type: "string" },
        subtitulo: { type: "string" },
        texto: {
          type: "string",
          description:
            "O texto, com marcação simples: '## ' título de seção, '### ' subtítulo, '- ' tópico, **negrito**, *itálico*, " +
            "tabela com | colunas |, e '---' sozinho na linha para quebra de página",
        },
        logo: { type: "boolean", description: "true põe o logo do Instituto Khouri no topo" },
        formato: { type: "string", enum: ["pdf", "word"], description: "Padrão pdf; word se ele for editar" },
        corrigir_id: corrigir,
      },
      required: ["nome", "tipo", "titulo", "texto"],
    },
  },
  {
    name: "ver_criacao",
    description:
      "Traz o original de uma arte, aula ou texto que você já criou, para corrigir ou fazer outra parecida. Sem id, lista as últimas.",
    input_schema: { type: "object", properties: { id: { type: "integer" } } },
  },
];

const TIPOS = { criar_arte: "Arte", criar_aula: "Aula" };
const MONTAR = { criar_arte: montarArte, criar_aula: montarAula, criar_texto: montarTexto };
export const ehCriacao = (n) => FERRAMENTAS_CRIACAO.some((f) => f.name === n);

// Monta o arquivo, mas só guarda no fim da resposta: enquanto ela confere e corrige,
// cada nova versão com o mesmo nome substitui a anterior.
export async function executarCriacao(ferramenta, dados, { fotos, prontas }) {
  if (ferramenta === "ver_criacao") return ver(dados.id);
  if (dados.corrigir_id && !buscarRelatorio(dados.corrigir_id)) throw new Error(`não existe criação com id ${dados.corrigir_id}`);
  const r = await MONTAR[ferramenta](dados, fotos); // { conteudo, ext, previa }
  prontas.set(`${ferramenta}:${dados.nome}`, { ferramenta, dados, ...r });
  if (!r.previa) return "Arquivo montado. Será entregue a ele junto com a sua resposta.";
  return [
    { type: "image", source: { type: "base64", media_type: "image/png", data: r.previa.toString("base64") } },
    { type: "text", text: "Esta é a arte pronta. Olhe com atenção: se algo estiver errado ou feio, corrija e chame de novo com o mesmo nome. Se estiver boa, é só responder a ele." },
  ];
}

export function guardarCriacoes(prontas) {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());
  return [...prontas.values()].map(({ ferramenta, dados, conteudo, ext }) => {
    const tipo = TIPOS[ferramenta] || dados.tipo;
    const r = dados.corrigir_id
      ? atualizarRelatorio(dados.corrigir_id, { data: hoje })
      : criarRelatorio({ paciente: dados.nome, tipo, assunto: dados.titulo || dados.nome, data: hoje, medico: "Dr. Aedo Khouri", situacao: "Entregue" });
    const limpo = dados.nome.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    const arquivo = guardarArquivo(r.id, `${limpo}.${ext}`, conteudo);
    db.prepare(
      "INSERT INTO criacoes (relatorio_id, ferramenta, dados) VALUES (?, ?, ?) ON CONFLICT(relatorio_id) DO UPDATE SET ferramenta = excluded.ferramenta, dados = excluded.dados, atualizado_em = datetime('now')"
    ).run(r.id, ferramenta, JSON.stringify({ ...dados, corrigir_id: undefined }));
    return { id: arquivo.id, relatorioId: r.id, nome: arquivo.nome, titulo: dados.titulo || dados.nome };
  });
}

function ver(id) {
  if (!id) {
    const lista = db
      .prepare("SELECT r.id, r.paciente nome, r.tipo, r.data FROM criacoes c JOIN relatorios r ON r.id = c.relatorio_id ORDER BY c.atualizado_em DESC, r.id DESC LIMIT 15")
      .all();
    return lista.map((c) => `id ${c.id} — ${c.tipo} — ${c.nome} — ${c.data}`).join("\n") || "Nenhuma criação guardada ainda.";
  }
  const c = db.prepare("SELECT * FROM criacoes WHERE relatorio_id = ?").get(id);
  return c ? `Feita com ${c.ferramenta}. Original:\n${c.dados}` : `Não existe criação com id ${id}.`;
}
