// Relatórios médicos: controle (situação, próximo passo) e arquivos.
import path from "node:path";
import express, { Router } from "express";
import {
  SITUACOES,
  listarRelatorios,
  criarRelatorio,
  atualizarRelatorio,
  apagarRelatorio,
  buscarRelatorio,
  importarRelatorios,
  guardarArquivo,
  localizarArquivo,
  apagarArquivo,
} from "../relatorios.js";

const router = Router();

const tentar = (fn) => (req, res) => {
  try {
    fn(req, res);
  } catch (erro) {
    res.status(400).json({ erro: erro.message });
  }
};

router.get("/", (req, res) => res.json({ situacoes: SITUACOES, relatorios: listarRelatorios() }));

router.post("/", tentar((req, res) => res.status(201).json(criarRelatorio(req.body))));

router.post("/importar", tentar((req, res) => {
  if (!Array.isArray(req.body?.linhas)) throw new Error("Planilha inválida.");
  res.status(201).json(importarRelatorios(req.body.linhas));
}));

router.get("/arquivos/:id", (req, res) => {
  const a = localizarArquivo(Number(req.params.id));
  if (!a) return res.status(404).json({ erro: "Arquivo não encontrado." });
  res.attachment(a.nome);
  res.type(a.tipo);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.sendFile(path.resolve(a.caminho), { dotfiles: "allow" });
});

router.delete("/arquivos/:id", (req, res) => {
  apagarArquivo(Number(req.params.id));
  res.status(204).end();
});

router.patch("/:id", tentar((req, res) => {
  const r = atualizarRelatorio(Number(req.params.id), req.body);
  if (!r) return res.status(404).json({ erro: "Relatório não encontrado." });
  res.json(r);
}));

router.delete("/:id", (req, res) => {
  apagarRelatorio(Number(req.params.id));
  res.status(204).end();
});

// O arquivo vem puro no corpo; o nome vai num cabeçalho para não aparecer no
// endereço (que fica registrado em logs) — costuma ter o nome do paciente.
router.post("/:id/arquivos", express.raw({ type: () => true, limit: "25mb" }), tentar((req, res) => {
  if (!buscarRelatorio(Number(req.params.id))) return res.status(404).json({ erro: "Relatório não encontrado." });
  const nome = decodeURIComponent(req.headers["x-nome-arquivo"] || "");
  res.status(201).json(guardarArquivo(Number(req.params.id), nome, req.body));
}));

export default router;
