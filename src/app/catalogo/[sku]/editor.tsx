"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { editarAnuncio, editarRascunho, lerAnuncio, lerFicha, lerRascunho, type ItemML, type LeituraAnuncio, type ParteEditada } from "./acoes";
import { GRUPOS, LinhaAtributo, Ico, type Valor } from "./ficha";
import type { AtributoML } from "./ml";
import { AREA, BTN, BTN_CHEIO, CURTA, ENTRADA, MEDIA, MONO, OB, ROT, SELECT } from "./estilo";

type Passo = "geral" | "atributos" | "envio" | "preco";
const PASSOS: [Passo, string][] = [
  ["geral", "Geral"],
  ["atributos", "Atributos"],
  ["envio", "Envio e exposição"],
  ["preco", "Preço"],
];
const LINHA = "grid grid-cols-1 items-center gap-[5px] mb-[15px] md:grid-cols-[150px_minmax(0,1fr)] md:gap-4";

const MOTIVO: Record<string, string> = {
  ok: "feito",
  guardado_ate_acabar_a_promocao: "o anúncio está em promoção; o preço cheio novo ficou guardado e vai quando a promoção acabar",
  preco_invalido: "preço inválido",
  escrita_desligada: "escrita no ML desligada enquanto a Lexos estiver ativa",
  sem_permissao: "seu perfil não pode mexer no catálogo",
};
const PARTE: Record<string, string> = {
  sincronia: "O que o ZYNTRA pode alterar",
  anuncio: "Anúncio no Mercado Livre",
  exposicao: "Grau de exposição",
  preco: "Preço",
  produto: "Atributos no produto",
  rascunho: "Rascunho",
  leitura: "Leitura do anúncio",
  geral: "Anúncio",
};

const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const numero = (v: string) => {
  const t = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
  const n = Number(t.trim());
  return t.trim() && Number.isFinite(n) ? n : null;
};

/** Valor de um atributo do anúncio, no formato da ficha. */
function doItem(a: NonNullable<ItemML["attributes"]>[number]): Valor {
  if (a.value_id === "-1") return { valor_id: null, valor_nome: "", unidade: null, nao_se_aplica: true };
  const st = a.values?.[0]?.struct;
  if (st) return { valor_id: null, valor_nome: String(st.number).replace(".", ","), unidade: st.unit, nao_se_aplica: false };
  if ((a.values?.length ?? 0) > 1) return { valor_id: null, valor_nome: a.values!.map((v) => v.name).join("; "), unidade: null, nao_se_aplica: false };
  return { valor_id: a.value_id, valor_nome: a.value_name ?? "", unidade: null, nao_se_aplica: false };
}

/** O atributo no formato que o ML recebe. */
function paraML(a: AtributoML, v: Valor) {
  if (v.nao_se_aplica) return { id: a.id, value_id: "-1", value_name: null };
  if (a.multi && v.valor_nome.includes(";")) {
    return { id: a.id, values: v.valor_nome.split(";").map((x) => x.trim()).filter(Boolean).map((name) => ({ name })) };
  }
  if (a.tipo === "number_unit") return { id: a.id, value_name: `${v.valor_nome.replace(",", ".")} ${v.unidade ?? a.unidadePadrao ?? ""}`.trim() };
  if (v.valor_id) return { id: a.id, value_id: v.valor_id };
  return { id: a.id, value_name: v.valor_nome };
}

const igual = (x?: Valor, y?: Valor) =>
  (x?.valor_nome ?? "") === (y?.valor_nome ?? "") && (x?.unidade ?? null) === (y?.unidade ?? null) && !!x?.nao_se_aplica === !!y?.nao_se_aplica;

/**
 * O "editar" de um anúncio: o painel de quatro passos da Lexos. Abre com o
 * anúncio lido do ML na hora. Salvar manda ao ML só o que mudou.
 */
export function EditorAnuncio({
  skuId,
  anuncioId,
  conta,
  valoresDoProduto,
  podeMexer,
  fechar,
  rascunho = false,
  escritaLigada,
}: {
  rascunho?: boolean;
  escritaLigada: boolean;
  skuId: string;
  anuncioId: string;
  conta: string;
  valoresDoProduto: Record<string, Valor>;
  podeMexer: boolean;
  fechar: () => void;
}) {
  const router = useRouter();
  const [passo, setPasso] = useState<Passo>("geral");
  const [leitura, setLeitura] = useState<LeituraAnuncio | null>(null);
  const [ficha, setFicha] = useState<AtributoML[] | null>(null);
  const [erroFicha, setErroFicha] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ParteEditada[] | null>(null);
  const [salvando, iniciar] = useTransition();

  // O que está no painel agora.
  const [titulo, setTitulo] = useState("");
  const [ean, setEan] = useState("");
  const [sincronia, setSincronia] = useState<"total" | "estoque_preco" | "nenhuma">("nenhuma");
  const [freteGratis, setFreteGratis] = useState(false);
  const [retirada, setRetirada] = useState(false);
  const [tipo, setTipo] = useState("gold_special");
  const [preco, setPreco] = useState("");
  const [estoque, setEstoque] = useState("");
  const ler = rascunho ? lerRascunho : lerAnuncio;
  const [valores, setValores] = useState<Record<string, Valor>>({});
  const [iniciais, setIniciais] = useState<Record<string, Valor>>({});

  useEffect(() => {
    let vivo = true;
    ler(anuncioId).then(async (r) => {
      if (!vivo) return;
      setLeitura(r);
      if (!r.ok) return;
      const it = r.item;
      setTitulo(it.title);
      setEan(it.attributes?.find((a) => a.id === "GTIN")?.value_name ?? "");
      setSincronia(r.sincronia);
      setFreteGratis(!!it.shipping?.free_shipping);
      setRetirada(!!it.shipping?.local_pick_up);
      setTipo(it.listing_type_id);
      setPreco(String(r.pendente ?? it.original_price ?? it.price).replace(".", ","));
      setEstoque(String(it.available_quantity));
      // Atributo é do produto: vale o do produto; se o produto não tem, o do anúncio.
      const v: Record<string, Valor> = {};
      for (const a of it.attributes ?? []) v[a.id] = doItem(a);
      for (const [k, x] of Object.entries(valoresDoProduto)) if (x.valor_nome || x.nao_se_aplica) v[k] = x;
      setValores(v);
      setIniciais(v);
      const f = await lerFicha(it.category_id);
      if (!vivo) return;
      if (f.ok) setFicha(f.atributos);
      else setErroFicha(f.erro);
    });
    return () => {
      vivo = false;
    };
  }, [anuncioId, valoresDoProduto, ler]);

  const item = leitura?.ok ? leitura.item : null;
  const emPromocao = !!item?.original_price;

  // O que mudou em relação ao que veio do ML.
  const mudancas = useMemo(() => {
    if (!item || !leitura?.ok) return { ml: {} as Record<string, unknown>, produto: [] as unknown[], n: 0 };
    const ml: Record<string, unknown> = {};
    const attrs: unknown[] = [];
    const produto: unknown[] = [];
    if (sincronia !== leitura.sincronia) ml.sincronia = sincronia;
    if (titulo.trim() !== item.title) ml.titulo = titulo.trim();
    const eanAntes = item.attributes?.find((a) => a.id === "GTIN")?.value_name ?? "";
    if (!rascunho && ean.trim() !== eanAntes) attrs.push({ id: "GTIN", value_name: ean.trim() });
    for (const a of ficha ?? []) {
      if (a.grupo === "ml" || a.id === "GTIN") continue;
      if (igual(valores[a.id], iniciais[a.id])) continue;
      const v = valores[a.id] ?? { valor_id: null, valor_nome: "", unidade: null, nao_se_aplica: false };
      if (!v.nao_se_aplica && !v.valor_nome.trim()) continue;
      attrs.push(paraML(a, v));
      produto.push({ atributo_id: a.id, valor_id: v.valor_id, valor_nome: v.valor_nome, unidade: v.unidade, nao_se_aplica: v.nao_se_aplica });
    }
    if (attrs.length) ml.atributos = attrs;
    if (freteGratis !== !!item.shipping?.free_shipping) ml.frete_gratis = freteGratis;
    if (retirada !== !!item.shipping?.local_pick_up) ml.retirada = retirada;
    if (tipo !== item.listing_type_id) ml.tipo_anuncio = tipo;
    const p = numero(preco);
    const base = leitura.pendente ?? item.original_price ?? item.price;
    if (p !== null && p !== Number(base)) ml.preco = p;
    if (rascunho) {
      const q = Number(estoque);
      if (Number.isInteger(q) && q >= 0 && q !== item.available_quantity) ml.estoque = q;
    }
    return { ml, produto, n: Object.keys(ml).length + (produto.length && !attrs.length ? 1 : 0) };
  }, [item, leitura, sincronia, titulo, ean, ficha, valores, iniciais, freteGratis, retirada, tipo, preco, estoque, rascunho]);

  function salvar() {
    setResultado(null);
    iniciar(async () => {
      const r = await (rascunho ? editarRascunho : editarAnuncio)(skuId, anuncioId, mudancas.ml, mudancas.produto);
      setResultado(r);
      if (r.every((x) => x.ok)) {
        const novo = await ler(anuncioId);
        setLeitura(novo);
        if (novo.ok) {
          setIniciais(valores);
          setTitulo(novo.item.title);
        }
      }
      router.refresh();
    });
  }

  const i = PASSOS.findIndex(([p]) => p === passo);
  // Com a escrita desligada, num anúncio publicado só "o que o ZYNTRA pode
  // alterar" se salva — o resto iria ao ML.
  const vaiAoML = !rascunho && Object.keys(mudancas.ml).some((k) => k !== "sincronia");
  const bloqueado = !escritaLigada && vaiAoML;
  const travado = !podeMexer;

  return (
    <div className="fixed inset-0 z-30 grid place-items-end bg-[rgba(17,25,28,.45)] md:place-items-center" onClick={fechar}>
      <div className="flex max-h-full w-[min(760px,100%)] flex-col overflow-hidden rounded-t-xl bg-superficie md:max-h-[92vh] md:rounded-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-[10px] border-b border-linha-suave px-[18px] py-[14px]">
          <Ico canal="ml" />
          <span className="text-[13px] font-semibold">Mercado Livre — {conta} · {rascunho ? "novo anúncio (rascunho)" : "editar anúncio"}</span>
          {!rascunho && <span className="font-mono text-[11px] text-suave">{anuncioId}</span>}
          <button type="button" className="ml-auto text-[18px] leading-none text-suave" onClick={fechar} aria-label="Fechar">×</button>
        </div>
        <div className="flex flex-wrap gap-[18px] border-b border-linha-suave px-[18px]">
          {PASSOS.map(([p, rot]) => (
            <button
              key={p}
              type="button"
              onClick={() => setPasso(p)}
              className={`border-b-2 px-[1px] py-[10px] text-[12.5px] ${passo === p ? "border-tinta font-semibold text-tinta" : "border-transparent text-suave"}`}
            >
              {rot}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-[18px]">
          {!leitura && <p className="text-[13px] text-suave">{rascunho ? "Abrindo o rascunho…" : "Lendo o anúncio no Mercado Livre…"}</p>}
          {leitura && !leitura.ok && <p className="text-[13px] font-semibold text-critico">{rascunho ? "Não deu para abrir o rascunho" : "Não deu para ler o anúncio no ML"}: {leitura.erro}</p>}
          {item && leitura?.ok && (
            <>
              {passo === "geral" && (
                <>
                  <div className={LINHA}>
                    <div className={ROT}>Conta</div>
                    <div className={AREA}><span className="text-[13px]">Mercado Livre - {conta}</span></div>
                  </div>
                  <div className={`${LINHA} !items-start`}>
                    <div className={`${ROT} md:pt-2`}>Título <span className={OB}>obrigatório</span></div>
                    <div className={AREA}>
                      <input className={ENTRADA} value={titulo} maxLength={60} onChange={(e) => setTitulo(e.target.value)} disabled={travado} />
                      <p className="m-0 mt-1 w-full text-[11px] text-suave">
                        {rascunho
                          ? "Vai para o ML como título do anúncio."
                          : item.sold_quantity > 0
                          ? `Este anúncio já vendeu ${item.sold_quantity}; o ML costuma recusar troca de título depois da primeira venda.`
                          : "O título ainda pode mudar, porque o anúncio não teve venda."}{" "}
                        · {titulo.length} / 60 caracteres
                      </p>
                    </div>
                  </div>
                  <div className={LINHA}>
                    <div className={ROT}>Categoria <span className={OB}>obrigatório</span></div>
                    <div className={AREA}><input className={ENTRADA} value={leitura.caminho.join(" > ") || item.category_id} disabled readOnly /></div>
                  </div>
                  <div className={LINHA}>
                    <div className={ROT}>EAN (GTIN)</div>
                    <div className={AREA}>
                      <input className={`${ENTRADA} ${MEDIA} ${MONO}`} value={ean} onChange={(e) => setEan(e.target.value)} disabled={travado || rascunho} />
                      {rascunho && <span className="text-[11px] text-suave">vem do produto</span>}
                    </div>
                  </div>
                  <div className={`${LINHA} !items-start`}>
                    <div className={`${ROT} md:pt-[2px]`}>O que o ZYNTRA pode alterar</div>
                    <div className={AREA}>
                      <div className="flex flex-col gap-[9px]">
                        {([
                          ["total", "Todas as informações"],
                          ["estoque_preco", "Estoque e preço"],
                          ["nenhuma", "Nenhuma informação"],
                        ] as const).map(([v, r]) => (
                          <label key={v} className="flex items-center gap-[9px] text-[13px]">
                            <input type="radio" name="sincronia" checked={sincronia === v} onChange={() => setSincronia(v)} disabled={travado} className="accent-tinta" />
                            {r}
                          </label>
                        ))}
                      </div>
                      <p className="m-0 mt-1 w-full text-[11px] text-suave">É esta escolha que separa o que é do ZYNTRA do que é do Pricing Hub.</p>
                    </div>
                  </div>
                </>
              )}

              {passo === "atributos" && (
                <>
                  <div className="mb-[18px] rounded-[9px] border border-[#c4d7e0] bg-[#e7eff3] px-4 py-[11px] text-[12.5px] leading-[1.55] text-[#17424f]">
                    <b>Atributo é informação do produto.</b> O que mudar aqui passa a valer para o produto no ZYNTRA e vai para este anúncio ao salvar.
                  </div>
                  {erroFicha && <p className="text-[13px] font-semibold text-critico">Não deu para ler os atributos da categoria no ML: {erroFicha}</p>}
                  {!ficha && !erroFicha && <p className="text-[13px] text-suave">Lendo os atributos da categoria no ML…</p>}
                  {ficha &&
                    GRUPOS.map(([g, t]) => {
                      const l = ficha.filter((a) => a.grupo === g && a.id !== "GTIN" && a.id !== "EMPTY_GTIN_REASON");
                      if (!l.length) return null;
                      const corpo = l.map((a) => (
                        <LinhaAtributo
                          key={a.id}
                          a={a}
                          valor={valores[a.id]}
                          mudar={(v) => setValores((x) => ({ ...x, [a.id]: v }))}
                          novo={false}
                          esmaece={false}
                          podeMexer={podeMexer}
                        />
                      ));
                      return g === "secundario" ? (
                        <details key={g} className="mt-4">
                          <summary className="cursor-pointer text-[13px] text-suave">{t} · {l.length}</summary>
                          <div className="mt-4">{corpo}</div>
                        </details>
                      ) : (
                        <div key={g}>
                          <h3 className="mb-3 mt-5 text-[15px] font-normal text-[#8d8a83] first:mt-0">{t}</h3>
                          {corpo}
                        </div>
                      );
                    })}
                </>
              )}

              {passo === "envio" && (
                <>
                  <div className={LINHA}>
                    <div className={ROT}>Frete</div>
                    <div className={AREA}>
                      <select className={SELECT} value={freteGratis ? "gratis" : "comprador"} onChange={(e) => setFreteGratis(e.target.value === "gratis")} disabled={travado}>
                        <option value="gratis">Grátis para todo o Brasil</option>
                        <option value="comprador">Por conta do comprador</option>
                      </select>
                    </div>
                  </div>
                  <div className={LINHA}>
                    <div className={ROT}>Entregar pessoalmente</div>
                    <div className={AREA}>
                      <label className="inline-flex items-center gap-2 text-[12.5px] text-suave">
                        <input type="checkbox" checked={retirada} onChange={(e) => setRetirada(e.target.checked)} disabled={travado} className="accent-tinta" />
                        {retirada ? "ligado" : "desligado"}
                      </label>
                    </div>
                  </div>
                  <div className={LINHA}>
                    <div className={ROT}>Grau de exposição</div>
                    <div className={AREA}>
                      <select className={`${SELECT} max-w-[220px]`} value={tipo} onChange={(e) => setTipo(e.target.value)} disabled={travado}>
                        <option value="gold_special">Clássico</option>
                        <option value="gold_pro">Premium</option>
                        {!["gold_special", "gold_pro"].includes(item.listing_type_id) && <option value={item.listing_type_id}>{item.listing_type_id}</option>}
                      </select>
                    </div>
                  </div>
                </>
              )}

              {passo === "preco" && (
                <>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
                    <div className="rounded-[10px] border-[1.5px] border-tinta p-[13px]">
                      <div className="text-[13px] font-semibold">Preço definido no ZYNTRA</div>
                      <div className="mt-1 text-[11.5px] leading-[1.5] text-suave">Você escolhe o preço cheio. O promocional é do Pricing Hub.</div>
                    </div>
                    <div className="rounded-[10px] border-[1.5px] border-linha p-[13px] opacity-50">
                      <div className="text-[13px] font-semibold">Preço sugerido pelo Mercado Livre</div>
                      <div className="mt-1 text-[11.5px] leading-[1.5] text-suave">Ainda não ligado no ZYNTRA.</div>
                    </div>
                  </div>
                  {emPromocao && (
                    <div className="mt-[18px] rounded-[9px] border border-atencao-linha bg-atencao-bg px-4 py-[11px] text-[12.5px] leading-[1.55] text-atencao">
                      <b>Em promoção agora:</b> vende a {reais(item.price)}, preço cheio {reais(item.original_price!)}. O ZYNTRA não mexe no preço promocional. O preço cheio que você puser aqui fica guardado e vai ao ML quando a promoção acabar.
                      {leitura.pendente !== null && <> Já há um guardado: {reais(Number(leitura.pendente))}.</>}
                    </div>
                  )}
                  <div className="mt-[18px]">
                    <div className={LINHA}>
                      <div className={ROT}>Preço</div>
                      <div className={AREA}>
                        <input className={`${ENTRADA} ${CURTA} ${MONO}`} inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} disabled={travado} />
                        <span className="text-[11px] text-suave">preço cheio</span>
                      </div>
                    </div>
                    <div className={`${LINHA} !items-start`}>
                      <div className={`${ROT} md:pt-[2px]`}>Preço para atacado</div>
                      <div className={AREA}>
                        <button type="button" className={BTN} disabled title="Ainda não ligado no ZYNTRA">Criar</button>
                        <p className="m-0 mt-1 w-full text-[11px] text-suave">Até 5 quantidades diferentes; quem tem CNPJ pode comprar por atacado.</p>
                      </div>
                    </div>
                    <div className={LINHA}>
                      <div className={ROT}>Estoque</div>
                      <div className={AREA}>
                        <input
                          className={`${ENTRADA} ${CURTA} ${MONO}`}
                          inputMode="numeric"
                          value={rascunho ? estoque : item.available_quantity}
                          onChange={(e) => setEstoque(e.target.value)}
                          disabled={!rascunho || travado}
                          readOnly={!rascunho}
                        />
                        {rascunho && <span className="text-[11px] text-suave">quantidade que o anúncio nasce com</span>}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {resultado && (
            <div className="mt-5 rounded-[9px] border border-linha px-4 py-3 text-[12.5px]">
              {resultado.length === 0 && <p className="m-0 text-suave">Nada mudou; nada foi mandado.</p>}
              {resultado.map((r, n) => (
                <p key={n} className={`m-0 py-[2px] ${r.ok ? "text-ok" : "text-critico"}`}>
                  <b>{PARTE[r.parte] ?? r.parte}:</b> {r.ok ? (MOTIVO[r.motivo] ?? r.motivo) : `recusado — ${MOTIVO[r.motivo] ?? r.motivo}`}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-[9px] border-t border-linha-suave bg-fundo px-[18px] py-[14px]">
          <button type="button" className={BTN} onClick={fechar}>Cancelar</button>
          <div className="ml-auto flex flex-wrap items-center gap-[9px]">
            {bloqueado && <span className="text-[11.5px] font-semibold text-atencao">Escrita no ML desligada enquanto a Lexos estiver ativa</span>}
            {mudancas.n > 0 && !bloqueado && <span className="text-[11.5px] text-suave">{mudancas.n} {mudancas.n === 1 ? "mudança" : "mudanças"}</span>}
            <button type="button" className={BTN} disabled={i === 0} onClick={() => setPasso(PASSOS[i - 1][0])}>‹ Voltar</button>
            <button type="button" className={BTN} disabled={i === PASSOS.length - 1} onClick={() => setPasso(PASSOS[i + 1][0])}>Avançar ›</button>
            <button type="button" className={BTN_CHEIO} disabled={!podeMexer || salvando || !item || mudancas.n === 0 || bloqueado} onClick={salvar}>
              {salvando ? "Salvando…" : "Salvar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

