// Rota do chat com a IA.
import { Router } from "express";
import { conversar } from "../anthropic.js";

const router = Router();

const MAX_ANEXOS = 10;
const TIPOS = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

// Um relatório demora, e o iPhone corta a ligação quando ele sai do app. O trabalho
// continua aqui, e o app busca a resposta depois pelo id do pedido. Repetir o mesmo
// pedido não faz tudo de novo (não gera o documento em dobro).
const GUARDA_MS = 60 * 60 * 1000;
const pedidos = new Map();

function trabalhar(id, dados) {
  for (const [k, p] of pedidos) if (Date.now() - p.em > GUARDA_MS) pedidos.delete(k);
  if (id && pedidos.has(id)) return pedidos.get(id).promessa;
  const promessa = conversar(dados).catch((err) => {
    console.error("Erro no chat:", err);
    // Fatura de banco às vezes vem com senha, e aí a IA não abre.
    const comSenha = err?.status === 400 && dados.anexos.some((a) => a.mediaType === "application/pdf" && Buffer.from(a.base64, "base64").includes("/Encrypt"));
    if (comSenha) return { erro: "Esse PDF está com senha, então não consigo ler. Abra ele no celular, tire fotos da tela de cada página e me mande. Não precisa me dizer a senha." };
    return { erro: "Não consegui falar com a IA agora. Tente de novo em um minuto." };
  });
  if (id) pedidos.set(id, { em: Date.now(), promessa });
  return promessa;
}

const responder = (res, r) => (r.erro ? res.status(500).json({ erro: r.erro }) : res.json(r));

router.post("/", async (req, res) => {
  const { message, history, imagem, imagens, pedidoId } = req.body || {};
  const anexos = (Array.isArray(imagens) ? imagens : imagem ? [imagem] : []).filter((a) => a?.base64);
  if (!message?.trim() && !anexos.length) return res.status(400).json({ erro: "Mensagem vazia." });
  if (anexos.length > MAX_ANEXOS) return res.status(400).json({ erro: `Mande até ${MAX_ANEXOS} fotos por vez.` });
  if (anexos.some((a) => !TIPOS.includes(a.mediaType))) return res.status(400).json({ erro: "Só consigo ler fotos e PDF." });
  const id = typeof pedidoId === "string" ? pedidoId.slice(0, 64) : null;
  responder(res, await trabalhar(id, { message, history: Array.isArray(history) ? history : [], anexos }));
});

// Espera até 20 segundos pela resposta; se ainda não saiu, o app pergunta de novo.
router.get("/:id", async (req, res) => {
  const p = pedidos.get(req.params.id);
  if (!p) return res.status(404).json({ erro: "A conversa foi interrompida. Veja na aba Relatórios se o documento ficou pronto." });
  const r = await Promise.race([p.promessa, new Promise((ok) => setTimeout(ok, 20_000))]);
  if (!r) return res.status(202).json({ pronto: false });
  responder(res, r);
});

export default router;
