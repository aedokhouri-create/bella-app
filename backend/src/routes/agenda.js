// O que vem dos outros apps para a agenda da Bella (só leitura).
import { Router } from "express";
import { listarCirurgiasDoPeriodo } from "../cmot.js";
import { listarContasJatai } from "../jatai.js";
import { listarCompromissos } from "../agendaGoogle.js";

const router = Router();
const DATA = /^\d{4}-\d{2}-\d{2}$/;

router.get("/cirurgias", async (req, res) => {
  const { de, ate } = req.query;
  if (!DATA.test(de) || !DATA.test(ate)) return res.status(400).json({ erro: "Período inválido." });
  try {
    res.json(await listarCirurgiasDoPeriodo(de, ate));
  } catch (erro) {
    console.warn("[agenda] CMOT não respondeu:", erro.message);
    res.status(502).json({ erro: "Não consegui buscar as cirurgias agora." });
  }
});

router.get("/google", async (req, res) => {
  const { de, ate } = req.query;
  if (!DATA.test(de) || !DATA.test(ate)) return res.status(400).json({ erro: "Período inválido." });
  try {
    res.json(await listarCompromissos(de, ate));
  } catch (erro) {
    res.status(502).json({ erro: erro.message });
  }
});

router.get("/jatai", async (req, res) => {
  try {
    res.json(await listarContasJatai());
  } catch (erro) {
    console.warn("[agenda] Jataí não respondeu:", erro.message);
    res.status(502).json({ erro: "Não consegui buscar as contas do Jataí agora." });
  }
});

export default router;
