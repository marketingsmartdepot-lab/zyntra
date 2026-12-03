import { notFound } from "next/navigation";
import { permissoesDeAgora } from "@/lib/permissoes";
import { dataHora, lerImportacao, type Situacao } from "./dados";
import { Grade } from "./grade";

const POR_PAGINA = 25;

/**
 * A aba Importação da conta: o "Importar anúncios" da Lexos. Só roda quando
 * alguém clica — pedido dela; a grade mostra o resultado de cada anúncio,
 * com o motivo quando ele não ligou a um produto.
 */
export async function AbaImportacao({
  conta,
  q,
}: {
  conta: string;
  q: { busca?: string; status?: string; pagina?: string };
}) {
  const [d, pode] = await Promise.all([lerImportacao(conta), permissoesDeAgora()]);
  if (!d) notFound();

  const totais = { total: d.linhas.length, ok: 0, erro: 0, fila: 0, aviso: 0 } as Record<Situacao, number> & { total: number };
  for (const l of d.linhas) totais[l.situacao]++;

  const busca = (q.busca ?? "").trim();
  const status = ["ok", "erro", "fila", "aviso"].includes(q.status ?? "") ? (q.status as Situacao) : "";
  const termo = busca.toLowerCase();
  const filtradas = d.linhas.filter(
    (l) =>
      (!status || l.situacao === status) &&
      (!termo || l.sku.toLowerCase().includes(termo) || l.titulo.toLowerCase().includes(termo) || l.id.toLowerCase().includes(termo)),
  );
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const pagina = Math.min(Math.max(1, Number(q.pagina) || 1), paginas);
  const linhas = filtradas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map((l) => ({ ...l, data: dataHora(l.lido_em) }));

  const v = d.varredura;
  const minutos =
    v?.iniciada_em && v.terminada_em
      ? Math.max(1, Math.round((new Date(v.terminada_em).getTime() - new Date(v.iniciada_em).getTime()) / 60000))
      : null;
  const progresso = `Importando… ${(v?.lidos ?? 0).toLocaleString("pt-BR")} de ${v?.total ? v.total.toLocaleString("pt-BR") : "?"} lidos${v?.ultimo_erro ? ` · último problema: ${v.ultimo_erro}` : ""}`;
  const ultima = v?.terminada_em
    ? `Só roda quando você clica · última: ${dataHora(v.iniciada_em).slice(0, 17)}, ${(v.total ?? v.lidos).toLocaleString("pt-BR")} lidos em ${minutos} min`
    : "Só roda quando você clica · ainda não importada";
  const detalhes = [
    { rotulo: "Data de execução", valor: dataHora(v?.iniciada_em ?? null) },
    { rotulo: "Terminou", valor: v?.terminada_em ? `${dataHora(v.terminada_em)}${minutos ? ` · ${minutos} min` : ""}` : d.rodando ? "ainda rodando" : "—" },
    { rotulo: "Tipo", valor: v?.quem ? `Padrão · rodada por ${v.quem}` : "Padrão" },
    { rotulo: "Anúncios lidos", valor: `${(v?.lidos ?? 0).toLocaleString("pt-BR")}${v?.total ? ` de ${v.total.toLocaleString("pt-BR")}` : ""}` },
    ...(v?.ultimo_erro ? [{ rotulo: "Último problema", valor: v.ultimo_erro }] : []),
  ];


  return (
    <Grade
        contaId={conta}
        linhas={linhas}
        totais={totais}
        filtrados={filtradas.length}
        pagina={pagina}
        paginas={paginas}
        porPagina={POR_PAGINA}
        busca={busca}
        status={status}
        rodando={d.rodando}
        progresso={progresso}
        ultima={ultima}
        detalhes={detalhes}
        podeMexer={pode.has("mexer_integracao") || pode.has("mexer_catalogo")}
    />
  );
}
