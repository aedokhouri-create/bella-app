// Conector da Bella para o Claude (servidor MCP remoto em /mcp).
//
// Com ele, o Claude (no claude.ai, no app do Claude ou no Claude Duet) lê e
// registra coisas na Bella pela conversa, sem abrir o app. Toda chamada exige o
// token emitido em mcp/oauth.js depois que o Dr. Aedo digita a senha da Bella.
//
// O que o conector NÃO faz, de propósito:
// - não abre o cofre (apólices, senhas, arquivos secretos): ele é cifrado com o
//   PIN, que o servidor nem guarda;
// - não apaga nada;
// - não envia mensagens nem e-mails.
import express from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import {
  listarTarefas,
  criarTarefa,
  atualizarTarefa,
  buscarTarefa,
  listarContas,
  criarConta,
  atualizarConta,
  buscarConta,
  listarContatos,
  buscarContatos,
  listarMemorias,
} from "../db.js";
import { listarCirurgiasDoDia } from "../cmot.js";
import { listarCompromissos } from "../agendaGoogle.js";
import { googleConectado } from "../googleCalendar.js";
import { sincronizarTarefaApple, sincronizarTarefaGoogle, sincronizarContaApple, sincronizarContaGoogle } from "../calendarioSync.js";
import { SITUACOES, atualizarRelatorio } from "../relatorios.js";
import { textoConsultaRelatorios, gerarEGuardarDocumento } from "../relatoriosIA.js";
import { provedorOAuth, receberAutorizacao } from "./oauth.js";

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{2}:\d{2}$/;

function hojeBahia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bahia" }).format(new Date());
}

function resposta(dados) {
  return { content: [{ type: "text", text: typeof dados === "string" ? dados : JSON.stringify(dados, null, 2) }] };
}

function erro(texto) {
  return { content: [{ type: "text", text: texto }], isError: true };
}

// Só os campos úteis para o Claude (sem ids internos de sincronização de calendário).
const tarefaResumo = ({ id, titulo, descricao, data, hora, prioridade, categoria, status, recorrencia }) => ({
  id, titulo, descricao, data, hora, prioridade, categoria, status, recorrencia,
});
const contaResumo = ({ id, titulo, valor, vencimento, categoria, status }) => ({ id, titulo, valor, vencimento, categoria, status });

function criarServidor() {
  const server = new McpServer({ name: "bella", version: "1.0.0" });
  const leitura = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  const escrita = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  server.registerTool(
    "listar_tarefas",
    {
      title: "Listar tarefas da Bella",
      description:
        "Lista as tarefas e lembretes da Bella. Por padrão traz só as pendentes. " +
        `Datas no formato YYYY-MM-DD (fuso de Salvador; hoje é calculado no servidor).`,
      inputSchema: {
        status: z.enum(["pendente", "concluida", "todas"]).optional().describe("Padrão: pendente"),
        de: z.string().regex(DATA).optional().describe("Só tarefas com data a partir deste dia"),
        ate: z.string().regex(DATA).optional().describe("Só tarefas com data até este dia"),
      },
      annotations: leitura,
    },
    async ({ status = "pendente", de, ate }) => {
      const lista = listarTarefas()
        .filter((t) => status === "todas" || t.status === status)
        .filter((t) => !de || (t.data && t.data >= de))
        .filter((t) => !ate || (t.data && t.data <= ate))
        .map(tarefaResumo);
      return resposta({ hoje: hojeBahia(), total: lista.length, tarefas: lista });
    }
  );

  server.registerTool(
    "criar_tarefa",
    {
      title: "Criar tarefa na Bella",
      description:
        "Cria uma tarefa/lembrete na Bella (e no calendário ligado a ela). Resolva datas relativas " +
        "('amanhã', 'sexta') para uma data absoluta antes de chamar.",
      inputSchema: {
        titulo: z.string().min(1).describe("Título curto e claro"),
        descricao: z.string().optional(),
        data: z.string().regex(DATA).optional().describe("YYYY-MM-DD"),
        hora: z.string().regex(HORA).optional().describe("HH:MM, 24h"),
        prioridade: z.enum(["baixa", "media", "alta"]).optional(),
        categoria: z.string().optional().describe("trabalho, pessoal, familia, saude, financeiro..."),
        recorrencia: z.enum(["mensal", "semanal"]).optional().describe("Só para tarefas que se repetem"),
        lembrete_min: z.number().int().min(-1).max(10080).optional().describe("Minutos antes da hora para avisar no celular; padrão 15; -1 = sem aviso"),
      },
      annotations: escrita,
    },
    async (dados) => {
      const tarefa = criarTarefa(dados);
      sincronizarTarefaApple(tarefa);
      sincronizarTarefaGoogle(tarefa);
      return resposta({ criada: tarefaResumo(tarefa) });
    }
  );

  server.registerTool(
    "concluir_tarefa",
    {
      title: "Marcar tarefa como feita",
      description: "Marca uma tarefa da Bella como concluída (ou volta para pendente). Use o id de listar_tarefas.",
      inputSchema: {
        id: z.number().int().describe("id da tarefa"),
        concluida: z.boolean().optional().describe("Padrão true. false volta a tarefa para pendente."),
      },
      annotations: { ...escrita, idempotentHint: true },
    },
    async ({ id, concluida = true }) => {
      if (!buscarTarefa(id)) return erro(`Não achei a tarefa ${id}.`);
      const tarefa = atualizarTarefa(id, { status: concluida ? "concluida" : "pendente" });
      sincronizarTarefaApple(tarefa);
      sincronizarTarefaGoogle(tarefa);
      return resposta({ atualizada: tarefaResumo(tarefa) });
    }
  );

  server.registerTool(
    "listar_contas_pagar",
    {
      title: "Listar contas a pagar",
      description: "Lista as contas a pagar da Bella (boletos, faturas, impostos). Por padrão só as pendentes.",
      inputSchema: {
        status: z.enum(["pendente", "pago", "todas"]).optional().describe("Padrão: pendente"),
        ate: z.string().regex(DATA).optional().describe("Só contas que vencem até este dia"),
      },
      annotations: leitura,
    },
    async ({ status = "pendente", ate }) => {
      const lista = listarContas()
        .filter((c) => status === "todas" || c.status === status)
        .filter((c) => !ate || c.vencimento <= ate)
        .map(contaResumo);
      return resposta({ hoje: hojeBahia(), total: lista.length, contas: lista });
    }
  );

  server.registerTool(
    "criar_conta_pagar",
    {
      title: "Criar conta a pagar",
      description:
        "Registra uma conta a pagar na Bella, com lembrete de vencimento. Não paga nada: só anota.",
      inputSchema: {
        titulo: z.string().min(1).describe("Ex.: 'Conta de luz', 'IPTU'"),
        vencimento: z.string().regex(DATA).describe("YYYY-MM-DD"),
        valor: z.number().nonnegative().optional().describe("Em reais"),
        categoria: z.string().optional().describe("moradia, cartao, saude, imposto, seguro..."),
      },
      annotations: escrita,
    },
    async (dados) => {
      const conta = criarConta(dados);
      sincronizarContaApple(conta);
      sincronizarContaGoogle(conta);
      return resposta({ criada: contaResumo(conta) });
    }
  );

  server.registerTool(
    "marcar_conta_paga",
    {
      title: "Marcar conta como paga",
      description:
        "Marca na Bella que uma conta já foi paga (ou volta para pendente). Só muda o registro; não faz pagamento.",
      inputSchema: {
        id: z.number().int().describe("id da conta, de listar_contas_pagar"),
        paga: z.boolean().optional().describe("Padrão true"),
      },
      annotations: { ...escrita, idempotentHint: true },
    },
    async ({ id, paga = true }) => {
      if (!buscarConta(id)) return erro(`Não achei a conta ${id}.`);
      const conta = atualizarConta(id, { status: paga ? "pago" : "pendente" });
      sincronizarContaApple(conta);
      sincronizarContaGoogle(conta);
      return resposta({ atualizada: contaResumo(conta) });
    }
  );

  server.registerTool(
    "consultar_cirurgias_cmot",
    {
      title: "Cirurgias do dia (CMOT)",
      description: "Lista as cirurgias do Dr. Aedo cadastradas no CMOT para uma data (padrão: hoje). Não inclui canceladas.",
      inputSchema: {
        data: z.string().regex(DATA).optional().describe("YYYY-MM-DD; padrão hoje"),
      },
      annotations: { ...leitura, openWorldHint: true },
    },
    async ({ data }) => {
      const alvo = data || hojeBahia();
      try {
        const lista = await listarCirurgiasDoDia(alvo);
        return resposta({ data: alvo, total: lista.length, cirurgias: lista });
      } catch (err) {
        return erro(`Não consegui consultar o CMOT agora (${err.message}).`);
      }
    }
  );

  server.registerTool(
    "consultar_google_agenda",
    {
      title: "Compromissos do Google Agenda",
      description: "Lista os compromissos da agenda do Google do Dr. Aedo num período (padrão: hoje). Não repete o que a Bella criou.",
      inputSchema: {
        de: z.string().regex(DATA).optional().describe("YYYY-MM-DD; padrão hoje"),
        ate: z.string().regex(DATA).optional().describe("YYYY-MM-DD; padrão igual a 'de'"),
      },
      annotations: { ...leitura, openWorldHint: true },
    },
    async ({ de, ate }) => {
      if (!googleConectado()) return erro("O Google não está conectado na Bella.");
      const inicio = de || hojeBahia();
      try {
        return resposta(await listarCompromissos(inicio, ate || inicio));
      } catch (err) {
        return erro(err.message);
      }
    }
  );

  server.registerTool(
    "listar_contatos",
    {
      title: "Contatos da Bella",
      description: "Lista os contatos salvos na Bella (nome, telefone e se é WhatsApp pessoal ou profissional).",
      inputSchema: {
        busca: z.string().optional().describe("Parte do nome; ignora acentos"),
      },
      annotations: leitura,
    },
    async ({ busca }) => {
      const lista = (busca ? buscarContatos(busca) : listarContatos()).map(({ id, nome, telefone, conta }) => ({ id, nome, telefone, conta }));
      return resposta({ total: lista.length, contatos: lista });
    }
  );

  server.registerTool(
    "listar_memorias",
    {
      title: "Memórias da Bella",
      description: "Lista o que a Bella guarda sobre as preferências e o contexto do Dr. Aedo.",
      inputSchema: {},
      annotations: leitura,
    },
    async () => resposta(listarMemorias().map(({ id, conteudo, criado_em }) => ({ id, conteudo, criado_em })))
  );

  server.registerTool(
    "consultar_relatorios",
    {
      title: "Relatórios médicos na Bella",
      description:
        "Consulta o controle de relatórios do Dr. Aedo: paciente, convênio, tipo, situação, próximo passo. " +
        "Use antes de atualizar ou refazer um relatório, para achar o id.",
      inputSchema: {
        busca: z.string().optional().describe("Paciente, convênio ou assunto"),
        grupo: z.enum(["para_resolver", "aguardando", "todos"]).optional().describe("Padrão: todos"),
      },
      annotations: leitura,
    },
    async (dados) => resposta(textoConsultaRelatorios(dados))
  );

  server.registerTool(
    "salvar_relatorio",
    {
      title: "Salvar relatório na Bella",
      description:
        "Guarda na aba Relatórios da Bella um relatório médico, contestação de glosa, orçamento ou atestado. " +
        "Envie o texto final; a Bella monta o PDF (ou Word) no formato do Dr. Aedo. Use sempre que terminar um " +
        "documento com ele, para ficar guardado lá. Entra como Rascunho: ele confere e assina. Ele é médico " +
        "assistente, não perito: sem conclusão pericial nem nexo causal, salvo pedido expresso. Dado que falta " +
        "fica como '[____]', nunca inventado.",
      inputSchema: {
        controle: z.object({
          paciente: z.string().min(1).describe("Nome completo do paciente"),
          convenio: z.string().optional(),
          tipo: z.string().describe("Ex.: Contestação de glosa, Relatório técnico (justificativa), Relatório para INSS / afastamento"),
          assunto: z.string().describe("Uma frase curta"),
        }),
        relatorio_id: z.number().int().optional().describe("Só para guardar uma versão corrigida de um relatório que já existe"),
        formato: z.enum(["pdf", "word"]).optional().describe("Padrão pdf"),
        titulo: z.string().describe("Ex.: RELATÓRIO MÉDICO"),
        subtitulo: z.string().optional(),
        identificacao: z.record(z.string(), z.string()).describe("Rótulo e valor: Paciente, Data de Nascimento, Convênio, Hospital, Cirurgião..."),
        secoes: z.array(z.object({ titulo: z.string(), texto: z.string().describe("Parágrafos separados por quebra de linha") })).min(1),
        fechamento: z
          .object({
            local: z.string().optional(),
            data: z.string().optional().describe("Por extenso"),
            nome: z.string().optional(),
            especialidade: z.string().optional(),
            crm: z.string().optional(),
          })
          .optional(),
      },
      annotations: escrita,
    },
    async (dados) => {
      try {
        const { relatorio, arquivo } = await gerarEGuardarDocumento(dados);
        return resposta({ guardado: true, id: relatorio.id, paciente: relatorio.paciente, arquivo: arquivo.nome, situacao: relatorio.situacao });
      } catch (err) {
        return erro(`Não consegui guardar o relatório (${err.message}).`);
      }
    }
  );

  server.registerTool(
    "atualizar_relatorio",
    {
      title: "Atualizar situação de um relatório",
      description: "Muda a situação, o próximo passo ou para quem foi enviado. Ache o id com consultar_relatorios.",
      inputSchema: {
        id: z.number().int(),
        situacao: z.enum(SITUACOES).optional(),
        proximo_passo: z.string().optional(),
        enviado_para: z.string().optional(),
      },
      annotations: { ...escrita, idempotentHint: true },
    },
    async ({ id, ...campos }) => {
      const r = atualizarRelatorio(id, campos);
      return r ? resposta({ atualizado: { id: r.id, paciente: r.paciente, situacao: r.situacao, proximo_passo: r.proximo_passo } }) : erro(`Não achei o relatório ${id}.`);
    }
  );

  return server;
}

// Endereço público da Bella (para os metadados do OAuth). Em produção vem de BELLA_URL
// ou, se ela faltar, de RENDER_EXTERNAL_URL (que o próprio Render preenche).
function urlBase() {
  const porta = process.env.PORT || 3001;
  return new URL(process.env.BELLA_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${porta}`);
}

// Monta tudo no app Express: rotas do OAuth na raiz, o formulário da senha e o /mcp.
export function montarConectorMcp(app) {
  const base = urlBase();
  const urlMcp = new URL("/mcp", base);

  app.use(
    mcpAuthRouter({
      provider: provedorOAuth,
      issuerUrl: base,
      resourceServerUrl: urlMcp,
      resourceName: "Bella",
    })
  );

  app.post("/mcp-autorizar", express.urlencoded({ extended: false }), receberAutorizacao);

  const exigeToken = requireBearerAuth({
    verifier: provedorOAuth,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(urlMcp),
  });

  // Sem estado: cada chamada cria um servidor e um transporte novos.
  app.post("/mcp", exigeToken, async (req, res) => {
    const server = criarServidor();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error("Erro no conector MCP:", err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Erro interno" }, id: null });
      }
    }
  });

  const naoPermitido = (req, res) =>
    res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Use POST." }, id: null });
  app.get("/mcp", exigeToken, naoPermitido);
  app.delete("/mcp", exigeToken, naoPermitido);
}
