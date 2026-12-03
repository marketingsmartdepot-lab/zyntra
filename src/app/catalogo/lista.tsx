import Link from "next/link";
import { criarClienteServidor } from "@/lib/supabase/server";
import { Botao } from "@/components/botao";
import { buscarEans, excluirSkus, sincronizarCatalogo } from "./acoes";
import { permissoesDeAgora } from "@/lib/permissoes";
import { Foto } from "../estoque/foto";

type Resumo = {
  total: number;
  com_bling: number;
  sem_bling: number;
  com_ean: number;
  sem_ean: number;
  sem_ean_no_bling: number;
  sem_foto: number;
  ultima_sincronizacao: string | null;
};

type Linha = {
  id: string;
  codigo: string;
  descricao: string;
  foto_url: string | null;
  erp_ref: string | null;
  marca: string | null;
  preco_venda: number | null;
  formato: string;
  criado_em: string;
  sku_codigos_barras: { codigo: string; principal: boolean }[] | null;
};

/** Quantos anúncios o produto tem no ML, por situação — a coluna Plataformas. */
type Plataforma = { ativos: number; pausados: number; finalizados: number };

const POR_PAGINA = 60;

/**
 * A lista do catálogo.
 *
 * Paginada no banco, não no navegador: com milhares de produtos, trazer tudo
 * para depois cortar na tela é o caminho mais curto para travar a máquina do
 * galpão.
 */
export async function ListaCatalogo({
  busca,
  pagina,
  filtro,
  conta,
  resumo,
  resultado,
  numeros,
}: {
  busca?: string;
  pagina?: string;
  filtro: string;
  conta?: string;
  resumo: Resumo | null;
  resultado?: string;
  numeros: Record<string, string | undefined>;
}) {
  const supabase = await criarClienteServidor();

  // Quem só enxerga o catálogo consulta; quem pode mexer vê os botões. A trava
  // de verdade está no banco — aqui é para a tela não oferecer o que o banco
  // vai recusar.
  const podeMexer = (await permissoesDeAgora()).has("mexer_catalogo");

  const n = Math.max(Number(pagina ?? 1) || 1, 1);
  const termo = (busca ?? "").trim();

  let consulta = supabase
    .from("skus")
    .select("id, codigo, descricao, foto_url, erp_ref, marca, preco_venda, formato, criado_em, sku_codigos_barras(codigo, principal)", {
      count: "exact",
    })
    .eq("ativo", true);

  if (termo) {
    consulta = consulta.or(`codigo.ilike.%${termo}%,descricao.ilike.%${termo}%`);
  }
  if (filtro === "sem_bling") consulta = consulta.is("erp_ref", null);
  if (filtro === "sem_foto") consulta = consulta.is("foto_url", null);

  // "Todas as Lojas", como na Lexos: só os produtos anunciados naquela conta.
  const { data: contasData } = await supabase.from("contas").select("id, apelido").order("apelido");
  const contas = (contasData ?? []) as { id: string; apelido: string }[];
  if (conta) {
    const [{ data: diretos }, { data: porVariacao }] = await Promise.all([
      supabase.from("anuncios").select("sku_id").eq("conta_id", conta).not("sku_id", "is", null),
      supabase.from("anuncio_variacoes").select("sku_id, anuncios!inner(conta_id)").eq("anuncios.conta_id", conta).not("sku_id", "is", null),
    ]);
    const daConta = [...new Set([...(diretos ?? []), ...(porVariacao ?? [])].map((x) => (x as { sku_id: string }).sku_id))];
    consulta = consulta.in("id", daConta.length ? daConta : ["00000000-0000-0000-0000-000000000000"]);
  }

  const { data, count } = await consulta
    .order("codigo")
    .range((n - 1) * POR_PAGINA, n * POR_PAGINA - 1);

  let linhas = (data ?? []) as unknown as Linha[];

  // "Sem código de barras" não dá para filtrar por embed no PostgREST sem
  // trazer tudo, então o recorte acontece aqui. Os outros filtram no banco.
  if (filtro === "sem_ean") {
    linhas = linhas.filter((l) => (l.sku_codigos_barras ?? []).length === 0);
  }

  const total = count ?? 0;
  const ultima = n * POR_PAGINA >= total;

  // Plataformas e quantidade, só para as linhas desta página.
  const ids = linhas.map((l) => l.id);
  const plataformas = new Map<string, Plataforma>();
  const saldos = new Map<string, number>();
  if (ids.length) {
    const [{ data: an }, { data: av }, { data: sd }] = await Promise.all([
      supabase.from("anuncios").select("sku_id, status").in("sku_id", ids),
      supabase.from("anuncio_variacoes").select("sku_id, anuncios!inner(id, status)").in("sku_id", ids),
      supabase.from("estoque_saldos").select("sku_id, em_estoque").in("sku_id", ids),
    ]);
    const contar = (sku: string, status: string) => {
      const p = plataformas.get(sku) ?? { ativos: 0, pausados: 0, finalizados: 0 };
      if (status === "active") p.ativos++;
      else if (status === "paused") p.pausados++;
      else p.finalizados++;
      plataformas.set(sku, p);
    };
    for (const a of (an ?? []) as { sku_id: string; status: string }[]) contar(a.sku_id, a.status);
    for (const v of (av ?? []) as unknown as { sku_id: string; anuncios: { status: string } }[]) contar(v.sku_id, v.anuncios.status);
    for (const s of (sd ?? []) as { sku_id: string; em_estoque: number }[]) saldos.set(s.sku_id, s.em_estoque);
  }

  const href = (mudanca: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const base = {
      busca: termo || undefined,
      filtro: filtro === "todos" ? undefined : filtro,
      conta: conta || undefined,
      pagina: undefined,
      ...mudanca,
    };
    for (const [k, v] of Object.entries(base)) if (v) p.set(k, v);
    const q = p.toString();
    return q ? `/catalogo?${q}` : "/catalogo";
  };

  return (
    <div className="flex flex-col gap-4 p-5">
      {resultado && <Aviso resultado={resultado} numeros={numeros} />}

      {/* ------------------------------------------- o que trava a bancada */}
      {resumo && resumo.sem_ean > 0 && (
        <div className="rounded-[9px] border border-atencao-linha bg-atencao-bg px-4 py-3">
          <p className="m-0 text-[13px] text-atencao">
            <b className="font-semibold">
              {resumo.sem_ean.toLocaleString("pt-BR")} produtos sem código de
              barras.
            </b>{" "}
            A conferência na bancada é por bipagem — sem código de barras, o
            operador não valida a caixa desses produtos.
            {resumo.sem_ean_no_bling > 0 && (
              <>
                {" "}
                Destes,{" "}
                <b className="font-semibold">
                  {resumo.sem_ean_no_bling.toLocaleString("pt-BR")} já foram
                  perguntados ao Bling e ele não tem o EAN cadastrado
                </b>{" "}
                — esses não se resolvem esperando.
              </>
            )}
          </p>
          {podeMexer && (
          <form action={buscarEans} className="mt-2 flex items-center gap-3">
            <Botao
              trabalhando="Consultando o Bling…"
              className="rounded-lg border border-atencao-linha bg-superficie px-3 py-[7px] text-[12.5px] font-semibold text-atencao"
            >
              Buscar agora no Bling
            </Botao>
            <span className="text-[12px] text-atencao">
              A busca já roda sozinha de minuto em minuto. O botão é para não
              esperar — vai uma leva de cada vez, porque o EAN só existe no
              detalhe de cada produto.
            </span>
          </form>
          )}
        </div>
      )}

      {/* ------------------------------------------------ barra, como na Lexos */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {podeMexer && (
          <Link href="/estoque/novo" className="text-[13px] font-semibold text-tinta">+ Adicionar</Link>
        )}
        <Link href={href({ pagina: String(n) })} className="text-[13px] font-semibold text-tinta">⟳ Atualizar</Link>
        <Link href="/catalogo" className="text-[13px] font-semibold text-tinta">× Limpar Filtros</Link>
        {podeMexer && (
          <form action={sincronizarCatalogo}>
            <Botao trabalhando="Trazendo o catálogo…" className="text-[13px] font-semibold text-tinta">
              Sincronizar com o Bling
            </Botao>
          </form>
        )}

        <form action="/catalogo" className="ml-auto flex flex-wrap items-center gap-2">
          {filtro !== "todos" && <input type="hidden" name="filtro" value={filtro} />}
          <select
            name="conta"
            defaultValue={conta ?? ""}
            aria-label="Loja"
            className="rounded-lg border border-linha bg-superficie px-3 py-[7px] text-[12.5px] font-semibold"
          >
            <option value="">Todas as Lojas</option>
            {contas.map((c) => (
              <option key={c.id} value={c.id}>{c.apelido}</option>
            ))}
          </select>
          <input
            id="catalogo-busca"
            name="busca"
            defaultValue={termo}
            placeholder="Buscar..."
            className="w-[220px] rounded-lg border border-linha bg-superficie px-3 py-[7px] text-[13px]"
          />
          <button type="submit" className="rounded-lg border border-linha px-3 py-[7px] text-[12.5px] font-semibold">
            Buscar
          </button>
        </form>
      </div>

      {resumo?.ultima_sincronizacao && (
        <p className="m-0 text-[12px] text-suave">
          Última sincronização com o Bling: {quando(resumo.ultima_sincronizacao)}. A descrição ajustada aqui não é
          sobrescrita. Plataformas: <span className="font-semibold text-ok">verde</span> = anúncios ativos,{" "}
          <span className="font-semibold text-[#b26a00]">laranja</span> = pausados,{" "}
          <span className="font-semibold text-suave">cinza</span> = finalizados.
        </p>
      )}

      {/* ------------------------------------------------ a tabela */}
      {linhas.length === 0 ? (
        <p className="m-0 rounded-[9px] border border-linha px-4 py-10 text-center text-[13.5px] text-suave">
          {termo || filtro !== "todos" || conta
            ? "Nenhum produto neste recorte."
            : "Catálogo vazio. Conecte o Bling em Integração › Estoque e sincronize."}
        </p>
      ) : (
        <form action={excluirSkus}>
          <div className="overflow-x-auto rounded-[9px] border border-linha">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {[
                    ["", "40px"], ["", "64px"], ["Plataformas", "120px"], ["Sku", "150px"], ["Tipo", "90px"],
                    ["Nome", ""], ["Marca", "110px"], ["Custo", "80px"], ["Preço", "90px"], ["Qtd", "64px"], ["Criado Em", "140px"],
                  ].map(([c, w], i) => (
                    <th
                      key={i}
                      style={w ? { width: w } : undefined}
                      className={`border-b border-linha bg-fundo px-3 py-[10px] text-[10.5px] font-semibold uppercase tracking-[0.12em] text-suave ${i >= 7 && i <= 9 ? "text-right" : "text-left"}`}
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => {
                  const ean =
                    (l.sku_codigos_barras ?? []).find((b) => b.principal) ??
                    (l.sku_codigos_barras ?? [])[0];
                  const pl = plataformas.get(l.id);
                  const qtd = saldos.get(l.id) ?? 0;

                  return (
                    <tr key={l.id} className="hover:bg-fundo">
                      <td className="border-b border-linha-suave px-3 py-2">
                        {podeMexer && (
                          <input type="checkbox" name="sku" value={l.id} aria-label={`Selecionar ${l.codigo}`} className="accent-[var(--color-tinta)]" />
                        )}
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2">
                        <Foto src={l.foto_url} tamanho={46} />
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2">
                        {pl ? (
                          <span className="flex flex-col items-start gap-[3px]">
                            {pl.ativos > 0 && <Chip cor="ok" titulo="anúncios ativos no Mercado Livre">meli: {pl.ativos}</Chip>}
                            {pl.pausados > 0 && <Chip cor="laranja" titulo="anúncios pausados no Mercado Livre">meli: {pl.pausados}</Chip>}
                            {pl.finalizados > 0 && <Chip cor="cinza" titulo="anúncios finalizados no Mercado Livre">meli: {pl.finalizados}</Chip>}
                          </span>
                        ) : (
                          <span className="text-[11.5px] text-suave">—</span>
                        )}
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2">
                        <Link href={`/catalogo/${l.id}`} className="font-mono text-[13px] font-semibold text-tinta underline decoration-linha underline-offset-[3px]">
                          {l.codigo}
                        </Link>
                        {ean ? (
                          <span className="mt-[2px] block font-mono text-[11px] text-suave">{ean.codigo}</span>
                        ) : (
                          <span className="mt-[2px] block text-[11px] font-semibold text-atencao">não bipa</span>
                        )}
                        {!l.erp_ref && <span className="mt-[2px] block text-[11px] font-semibold text-critico">sem vínculo no Bling</span>}
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2 text-[12.5px]">
                        {l.formato === "com_variacao" ? "Variação" : "Simples"}
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2">
                        <Link href={`/catalogo/${l.id}`} className="text-[13px] leading-snug text-tinta hover:underline">
                          {l.descricao}
                        </Link>
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2 text-[12.5px]">{l.marca ?? "—"}</td>
                      <td className="border-b border-linha-suave px-3 py-2 text-right text-[12.5px] text-suave">—</td>
                      <td className="border-b border-linha-suave px-3 py-2 text-right font-mono text-[12.5px] tabular-nums">
                        {l.preco_venda != null ? `R$ ${Number(l.preco_venda).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "—"}
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2 text-right">
                        <Link href={`/estoque/${l.id}/lancamentos`} className={`font-mono text-[12.5px] tabular-nums underline decoration-linha underline-offset-[3px] ${qtd < 0 ? "text-critico" : "text-tinta"}`}>
                          {qtd}
                        </Link>
                      </td>
                      <td className="border-b border-linha-suave px-3 py-2 font-mono text-[11.5px] text-suave">
                        {new Date(l.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "America/Sao_Paulo" })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {podeMexer && (
              <details className="relative">
                <summary className="cursor-pointer list-none text-[13px] font-semibold text-tinta">⋮ Outras ações</summary>
                <div className="absolute z-10 mt-2 w-[320px] rounded-[9px] border border-linha bg-superficie p-3 shadow-lg">
                  <Botao trabalhando="Apagando…" className="text-[13px] font-semibold text-critico">
                    Excluir selecionados
                  </Botao>
                  <p className="m-0 mt-1 text-[11.5px] leading-relaxed text-suave">
                    Apaga de vez. Produto que já passou por conferência, baixa, anúncio ou kit é recusado pelo banco — esse
                    volta nomeado.
                  </p>
                </div>
              </details>
            )}

            <span className="flex-1" />

            {total > POR_PAGINA && (
              <span className="flex items-center gap-3 text-[13px]">
                {n > 1 && (
                  <Link href={href({ pagina: String(n - 1) })} className="font-semibold">← anteriores</Link>
                )}
                <span className="text-suave tabular-nums">
                  {(n - 1) * POR_PAGINA + 1}–{Math.min(n * POR_PAGINA, total)} de {total.toLocaleString("pt-BR")}
                </span>
                {!ultima && (
                  <Link href={href({ pagina: String(n + 1) })} className="font-semibold">próximos →</Link>
                )}
              </span>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * O que a última ação fez, em números.
 *
 * "Concluído" não diz nada. Quantos entraram, quantos ficaram de fora e por
 * quê é o que permite confiar — ou desconfiar — do resultado.
 */
function Aviso({
  resultado,
  numeros,
}: {
  resultado: string;
  numeros: Record<string, string | undefined>;
}) {
  if (resultado === "apagados") {
    const bloqueados = (() => {
      try {
        return JSON.parse(numeros.bloqueados ?? "[]") as {
          codigo: string;
          motivo: string;
        }[];
      } catch {
        return [];
      }
    })();

    return (
      <div className="rounded-[9px] border border-ok-linha bg-ok-bg px-4 py-3 text-[13px] text-ok">
        <b className="font-semibold">
          {numeros.apagados} {numeros.apagados === "1" ? "produto apagado" : "produtos apagados"}.
        </b>
        {bloqueados.length > 0 && (
          <div className="mt-2 text-critico">
            <b className="font-semibold">
              {bloqueados.length} não {bloqueados.length === 1 ? "pôde" : "puderam"} ser apagados:
            </b>
            <ul className="m-0 mt-1 list-none p-0">
              {bloqueados.map((b) => (
                <li key={b.codigo} className="font-normal">
                  <span className="font-mono font-semibold">{b.codigo}</span> — {b.motivo}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  if (resultado === "eans") {
    const [achados, vistos] = (numeros.eans ?? "0-0").split("-");
    return (
      <p className="m-0 rounded-[9px] border border-ok-linha bg-ok-bg px-4 py-3 text-[13px] text-ok">
        <b className="font-semibold">{achados} códigos de barras encontrados</b> em{" "}
        {vistos} produtos consultados no Bling.
        {Number(achados) === 0 && Number(vistos) > 0 && (
          <span className="font-normal">
            {" "}
            Nenhum destes tem EAN cadastrado no Bling.
          </span>
        )}
      </p>
    );
  }

  if (resultado === "ok" || resultado === "parcial") {
    return (
      <p className="m-0 rounded-[9px] border border-ok-linha bg-ok-bg px-4 py-3 text-[13px] text-ok">
        <b className="font-semibold">
          {resultado === "parcial"
            ? "Sincronização parcial — o catálogo é maior que o previsto."
            : "Catálogo sincronizado."}
        </b>{" "}
        <span className="font-normal">
          {numeros.lidos} produtos lidos
          {Number(numeros.criados ?? 0) > 0 && <> · {numeros.criados} criados</>}
          {Number(numeros.casados ?? 0) > 0 && <> · {numeros.casados} vinculados</>}
          {Number(numeros.sem_codigo ?? 0) > 0 && (
            <> · {numeros.sem_codigo} sem código, de fora</>
          )}
          {Number(numeros.repetidos ?? 0) > 0 && (
            <> · {numeros.repetidos} com código repetido no Bling, de fora</>
          )}
          .
        </span>
        {resultado === "parcial" && (
          <span className="mt-1 block font-normal">
            Sincronize de novo para continuar de onde parou.
          </span>
        )}
      </p>
    );
  }

  const falha: Record<string, string> = {
    sem_conexao: "Conecte o Bling em Integração › Estoque antes de sincronizar.",
    conexao_expirada: "A autorização do Bling expirou. Autorize de novo em Integração › Estoque.",
    conexao_recusada: "O Bling recusou a credencial. Autorize de novo em Integração › Estoque.",
    recusado: "O Bling recusou a consulta no meio da sincronização.",
    rede: "A conexão com o Bling caiu no meio. O que já entrou está gravado.",
    sem_permissao: "Só líder ou administrador mexe no catálogo.",
    nada_selecionado: "Nenhum produto marcado.",
    erro: "Não foi possível concluir.",
  };

  return (
    <p className="m-0 rounded-[9px] border border-critico-linha bg-critico-bg px-4 py-3 text-[13px] font-semibold text-critico">
      {falha[resultado] ?? "Não foi possível concluir."}
    </p>
  );
}

function quando(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
}

function Chip({ cor, titulo, children }: { cor: "ok" | "laranja" | "cinza"; titulo: string; children: React.ReactNode }) {
  const fundo = cor === "ok" ? "bg-ok" : cor === "laranja" ? "bg-[#b26a00]" : "bg-[#9a968c]";
  return (
    <span title={titulo} className={`rounded-full px-2 py-[2px] text-[10.5px] font-semibold text-superficie ${fundo}`}>
      {children}
    </span>
  );
}
