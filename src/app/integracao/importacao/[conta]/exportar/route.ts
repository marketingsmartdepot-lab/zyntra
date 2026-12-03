import { NextResponse } from "next/server";
import { criarClienteServidor } from "@/lib/supabase/server";
import { dataHora, lerImportacao } from "../dados";

const ROTULO = { ok: "ligado", erro: "erro", fila: "na fila", aviso: "aviso" } as const;

/** "Exportar Excel": a grade inteira da conta, em CSV que o Excel abre. */
export async function GET(_: Request, { params }: { params: Promise<{ conta: string }> }) {
  const { conta } = await params;
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Entre no ZYNTRA primeiro.", { status: 401 });
  const d = await lerImportacao(conta);
  if (!d) return new NextResponse("Conta não encontrada.", { status: 404 });

  const campo = (v: string) => `"${v.replaceAll('"', '""')}"`;
  const linhas = [
    ["Sku", "Título", "Plataforma Id", "Tipo", "Data de importação", "Status Plataforma", "Status", "Retorno"],
    ...d.linhas.map((l) => [l.sku, l.titulo, l.id, l.tipo, dataHora(l.lido_em), l.status_ml, ROTULO[l.situacao], l.retorno]),
  ];
  const csv = "﻿" + linhas.map((l) => l.map(campo).join(";")).join("\r\n");
  const nome = `importacao-${d.conta.apelido.replace(/[^\w-]+/g, "_")}.csv`;
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nome}"`,
    },
  });
}
