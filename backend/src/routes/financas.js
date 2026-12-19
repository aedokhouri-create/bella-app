// Contas fixas, faturas e gastos, para a tela de Finanças.
import { Router } from "express";
import {
  CATEGORIAS_GASTO, apagarFatura, apagarGasto, listarFaturas, listarFixas, mudarCategoriaGasto, resumoGastos, salvarFixa,
} from "../financas.js";
import { sincronizarFixa } from "../calendarioSync.js";

const router = Router();
const tentar = (fn) => (req, res) => {
  try {
    fn(req, res);
  } catch (erro) {
    res.status(400).json({ erro: erro.message[0].toUpperCase() + erro.message.slice(1) + "." });
  }
};

router.get("/fixas", (req, res) => res.json(listarFixas()));
router.post("/fixas", tentar((req, res) => {
  const r = salvarFixa(req.body || {});
  sincronizarFixa(r);
  res.json(r.fixa);
}));
router.get("/gastos", (req, res) => {
  res.json({ ...resumoGastos(req.query), faturas: listarFaturas(), categoriasPossiveis: CATEGORIAS_GASTO });
});
router.patch("/gastos/:id", tentar((req, res) => {
  mudarCategoriaGasto(Number(req.params.id), req.body?.categoria);
  res.json({ ok: true });
}));
router.delete("/gastos/:id", (req, res) => { apagarGasto(Number(req.params.id)); res.status(204).end(); });
router.delete("/faturas/:id", (req, res) => { apagarFatura(Number(req.params.id)); res.status(204).end(); });

export default router;
