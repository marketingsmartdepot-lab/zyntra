"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Foto } from "../../estoque/foto";
import { adicionarRascunhos, agirEmAnuncios, desvincularAnuncios, excluirRascunhos, publicarRascunhos } from "./acoes";
import { EditorAnuncio } from "./editor";
import type { Valor } from "./ficha";
import { BTN, BTN_CHEIO, FAIXA_ATENCAO, FAIXA_CRITICO, TD, TH } from "./estilo";

export type LinhaAnuncio = {
  id: string;
  conta: string;
  titulo: string;
  categoria: string | null;
  status: string;
  sub_status: string[] | null;
  preco: number | null;
  estoque: number | null;
  vendidos: number | null;
  tipo_anuncio: string | null;
  catalogo: boolean | null;
  frete_modo: string | null;
  logistica: string | null;
  foto_url: string | null;
  permalink: string | null;
  tem_variacoes: boolean | null;
  origem_fotos: "padrao" | "conta" | "anuncio";
};

const STATUS: Record<string, [string, string]> = {
  active: ["Ativo", "border-ok-linha bg-ok-bg text-ok"],
  paused: ["Pausado", "border-atencao-linha bg-atencao-bg text-atencao"],
  closed: ["Finalizado", "border-critico-linha bg-critico-bg text-critico"],
  under_review: ["Em revisão", "border-linha bg-fundo text-suave"],
  inactive: ["Inativo", "border-linha bg-fundo text-suave"],
};

const SUB_STATUS: Record<string, string> = {
  out_of_stock: "sem estoque",
  paused_by_seller: "pausado pelo vendedor",
  waiting_for_patch: "esperando correção",
  picture_download_pending: "baixando fotos",
  warning: "com alerta do ML",
};

type Acao = "pausar" | "ativar" | "excluir" | "atualizar" | "publicar" | "conferir" | "desvincular";
type Pergunta = "pausar" | "ativar" | "excluir" | "publicar" | "desvincular";
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const PERGUNTA: Record<Pergunta, (ml: number, rasc: number) => string> = {
  pausar: (n) => `Pausar ${plural(n, "anúncio", "anúncios")} no Mercado Livre? ${n === 1 ? "Ele sai" : "Eles saem"} do ar até alguém ativar de novo.`,
  ativar: (n) => `Ativar ${plural(n, "anúncio", "anúncios")} no Mercado Livre? Anúncio sem estoque o ML recusa.`,
  excluir: (n, r) =>
    [
      n ? `Excluir ${plural(n, "anúncio", "anúncios")} no Mercado Livre? ${n === 1 ? "Ele é finalizado e sai" : "Eles são finalizados e saem"} do ar; ficam na lista como Finalizado e só voltam republicando.` : "",
      r ? `${plural(r, "rascunho é apagado", "rascunhos são apagados")} (nunca foram ao ML).` : "",
    ].filter(Boolean).join(" "),
  publicar: (_n, r) =>
    `Publicar ${plural(r, "anúncio novo", "anúncios novos")} no Mercado Livre? ${r === 1 ? "Ele entra" : "Eles entram"} no ar com o título, preço, estoque, fotos e ficha técnica do rascunho. "Conferir no ML" faz o ML checar tudo sem publicar.`,
  desvincular: (n) =>
    `Desvincular ${plural(n, "anúncio", "anúncios")} deste produto? No Mercado Livre nada muda; só o ZYNTRA deixa de ligar ${n === 1 ? "esse anúncio" : "esses anúncios"} a este SKU.`,
};

export type LinhaRascunho = {
  id: string;
  conta: string;
  titulo: string;
  preco: number | null;
  estoque: number | null;
  tipo_anuncio: string;
  ultimo_erro: string | null;
};

const reais = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A aba Anúncios: a mesma grade da Lexos, lida da cópia que a varredura faz
 * de todos os anúncios das contas conectadas, mais os rascunhos de anúncios
 * novos. Tudo o que escreve no ML pede confirmação antes.
 */
export function Anuncios({
  skuId,
  codigo,
  linhas,
  varredura,
  podeMexer,
  valoresDoProduto,
  rascunhos,
  contas,
  capa,
  categoria,
  escritaLigada,
}: {
  escritaLigada: boolean;
  skuId: string;
  codigo: string;
  linhas: LinhaAnuncio[];
  varredura: string | null;
  podeMexer: boolean;
  valoresDoProduto: Record<string, Valor>;
  rascunhos: LinhaRascunho[];
  contas: { id: string; apelido: string }[];
  capa: string | null;
  categoria: string | null;
}) {
  const [editando, setEditando] = useState<{ id: string; conta: string; rascunho: boolean } | null>(null);
  const [adicionar, setAdicionar] = useState(false);
  const [contasNovas, setContasNovas] = useState<Set<string>>(new Set());
  const router = useRouter();
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [pergunta, setPergunta] = useState<Pergunta | null>(null);
  const [resultados, setResultados] = useState<Map<string, { ok: boolean; motivo: string }>>(new Map());
  const [falha, setFalha] = useState<string | null>(null);
  const [resumo, setResumo] = useState<string | null>(null);
  const [trabalhando, iniciar] = useTransition();
  const idsRasc = new Set(rascunhos.map((r) => r.id));
  const mlMarcados = [...marcados].filter((i) => !idsRasc.has(i));
  const rascMarcados = [...marcados].filter((i) => idsRasc.has(i));
  const total = linhas.length + rascunhos.length;
  const desligada = !escritaLigada;
  const DESLIGADA = "Escrita no Mercado Livre desligada enquanto a Lexos estiver ativa.";
  const todos = total > 0 && marcados.size === total;

  function marcar(id: string) {
    const n = new Set(marcados);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setMarcados(n);
  }

  function rodar(acao: Acao) {
    setPergunta(null);
    setFalha(null);
    setResumo(null);
    iniciar(async () => {
      const saida: { id: string | null; ok: boolean; motivo: string }[] = [];
      const ml = acao === "atualizar" && marcados.size === 0 ? linhas.map((l) => l.id) : mlMarcados;
      if (["atualizar", "pausar", "ativar", "excluir"].includes(acao) && ml.length) {
        const r = await agirEmAnuncios(skuId, ml.slice(0, 50), acao as "pausar" | "ativar" | "excluir" | "atualizar");
        saida.push(...r.map((x) => ({ id: x.anuncio_id, ok: x.ok, motivo: x.ok && x.motivo === "ok" ? "feito" : x.ok ? x.motivo : `ML recusou: ${x.motivo}` })));
      }
      if (acao === "excluir" && rascMarcados.length) saida.push(...(await excluirRascunhos(skuId, rascMarcados)));
      if (acao === "desvincular" && ml.length) saida.push(...(await desvincularAnuncios(skuId, ml)));
      if ((acao === "publicar" || acao === "conferir") && rascMarcados.length) {
        const r = await publicarRascunhos(skuId, rascMarcados, acao === "conferir");
        saida.push(...r.map((x) => ({ ...x, motivo: x.ok ? (x.anuncio_id ? `${x.motivo} — ${x.anuncio_id}` : x.motivo) : `ML recusou: ${x.motivo}` })));
      }
      const geral = saida.find((x) => !x.id);
      if (geral) {
        setFalha(geral.motivo);
        return;
      }
      setResultados(new Map(saida.map((x) => [x.id as string, { ok: x.ok, motivo: x.motivo }])));
      const ok = saida.filter((x) => x.ok).length;
      setResumo(
        acao === "conferir"
          ? `${ok} de ${saida.length} aceitos pelo ML na conferência. Nada foi publicado.`
          : `${ok} de ${saida.length} feitos${saida.length - ok ? ` · ${saida.length - ok} recusados — o motivo está em cada linha` : ""}.`,
      );
      if (acao !== "conferir") setMarcados(new Set());
      router.refresh();
    });
  }

  function criarRascunhos() {
    setFalha(null);
    setResumo(null);
    iniciar(async () => {
      const r = await adicionarRascunhos(skuId, [...contasNovas]);
      const ruim = r.filter((x) => !x.ok);
      if (ruim.length) setFalha(ruim.map((x) => x.motivo).join(" · "));
      else setResumo(`${plural(r.length, "rascunho criado", "rascunhos criados")}. Ajuste no "editar" e marque para Publicar.`);
      setAdicionar(false);
      setContasNovas(new Set());
      router.refresh();
    });
  }

  return (
    <>
      {desligada && (
        <div className={FAIXA_ATENCAO}>
          <b>Escrita no Mercado Livre desligada enquanto a Lexos estiver ativa.</b> Funcionam: Atualizar, abrir o editar, criar e ajustar rascunhos, Conferir no ML, Desvincular e &quot;O que o ZYNTRA pode alterar&quot;. Ficam travados até ligar: Publicar, Pausar, Ativar, Excluir anúncio e o Salvar de mudanças no ML.
        </div>
      )}
      {varredura && <div className="border-b border-[#c4d7e0] bg-[#e7eff3] px-5 py-[11px] text-[12.5px] text-[#17424f]">{varredura}</div>}
      <div className="flex flex-wrap items-center gap-2 border-b border-linha bg-superficie px-5 py-[10px]">
        <button type="button" className={BTN} disabled={!podeMexer || trabalhando} onClick={() => setAdicionar(true)}>+ Adicionar</button>
        <button type="button" className={BTN} disabled={!podeMexer || trabalhando || !linhas.length} onClick={() => rodar("atualizar")} title="Lê de novo no ML os marcados, ou todos se nenhum estiver marcado">
          Atualizar
        </button>
        <button type="button" className={BTN_CHEIO} disabled={!podeMexer || trabalhando || !rascMarcados.length} onClick={() => setPergunta("publicar")} title={desligada ? `${DESLIGADA} Dá para Conferir no ML.` : "Publica os rascunhos marcados"}>
          Publicar
        </button>
        <button type="button" className={BTN} disabled={desligada || !podeMexer || trabalhando || !mlMarcados.length} title={desligada ? DESLIGADA : undefined} onClick={() => setPergunta("pausar")}>Pausar</button>
        <button type="button" className={BTN} disabled={desligada || !podeMexer || trabalhando || !mlMarcados.length} title={desligada ? DESLIGADA : undefined} onClick={() => setPergunta("ativar")}>Ativar</button>
        <button type="button" className={BTN} disabled={!podeMexer || trabalhando || !mlMarcados.length} onClick={() => setPergunta("desvincular")}>Desvincular</button>
        <button
          type="button"
          className={BTN}
          disabled={!podeMexer || trabalhando || !marcados.size || (desligada && mlMarcados.length > 0)}
          title={desligada ? "Com a escrita desligada, Excluir só apaga rascunhos." : undefined}
          onClick={() => setPergunta("excluir")}
        >
          Excluir
        </button>
        <span className="ml-auto text-[11.5px] text-suave">
          {trabalhando ? "Falando com o Mercado Livre…" : marcados.size ? `${marcados.size} marcado${marcados.size === 1 ? "" : "s"}` : ""}
        </span>
      </div>
      {pergunta && (
        <div className={FAIXA_ATENCAO}>
          {desligada && pergunta === "publicar"
            ? `${DESLIGADA} Dá para conferir no ML se ${rascMarcados.length === 1 ? "o rascunho está pronto" : "os rascunhos estão prontos"} — o ML checa tudo e nada é publicado.`
            : PERGUNTA[pergunta](mlMarcados.length, rascMarcados.length)}
          <div className="mt-2 flex flex-wrap gap-2">
            {pergunta === "publicar" && (
              <button type="button" className={BTN} onClick={() => rodar("conferir")}>Conferir no ML (não publica)</button>
            )}
            {!(desligada && pergunta === "publicar") && (
              <button type="button" className={`${BTN} ${pergunta === "excluir" ? "!border-critico-linha !text-critico" : ""}`} onClick={() => rodar(pergunta)}>
                Sim, {pergunta}
              </button>
            )}
            <button type="button" className={BTN} onClick={() => setPergunta(null)}>Não</button>
          </div>
        </div>
      )}
      {adicionar && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-[rgba(17,25,28,.45)] p-4" onClick={() => setAdicionar(false)}>
          <div className="w-[min(440px,100%)] rounded-[11px] bg-superficie p-[18px]" onClick={(e) => e.stopPropagation()}>
            <h3 className="m-0 mb-[14px] text-[13.5px] font-semibold">Adicionar novo anúncio</h3>
            <span className="mb-[5px] block text-[11.5px] font-semibold text-suave">Plataforma</span>
            <select className="w-full border-0 border-b border-linha bg-transparent px-[2px] py-[7px] text-[13px]" defaultValue="ml">
              <option value="ml">Mercado Livre</option>
              <option value="shopee" disabled>Shopee — sem conexão</option>
            </select>
            <span className="mb-[5px] mt-4 block text-[11.5px] font-semibold text-suave">Contas</span>
            <div className="flex flex-col gap-2">
              {contas.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="accent-tinta"
                    checked={contasNovas.has(c.id)}
                    onChange={() => {
                      const n = new Set(contasNovas);
                      if (n.has(c.id)) n.delete(c.id);
                      else n.add(c.id);
                      setContasNovas(n);
                    }}
                  />
                  {c.apelido}
                </label>
              ))}
            </div>
            <p className="mb-0 mt-2 text-[11px] text-suave">Marca várias contas e sai um rascunho em cada uma. Nada vai ao ML antes de Publicar.</p>
            <div className="mt-[18px] flex justify-end gap-[9px]">
              <button type="button" className={BTN} onClick={() => setAdicionar(false)}>Cancelar</button>
              <button type="button" className={BTN_CHEIO} disabled={!contasNovas.size || trabalhando} onClick={criarRascunhos}>OK</button>
            </div>
          </div>
        </div>
      )}
      {falha && <div className={FAIXA_CRITICO}>{falha}</div>}
      {resumo && <div className="border-b border-ok-linha bg-ok-bg px-5 py-[11px] text-[12.5px] font-semibold text-ok">{resumo}</div>}
      <div className="overflow-x-auto bg-superficie">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={`${TH} w-[38px]`}>
                <input type="checkbox" aria-label="Marcar todos" checked={todos} disabled={!podeMexer || !total} onChange={() => setMarcados(todos ? new Set() : new Set([...rascunhos.map((r) => r.id), ...linhas.map((l) => l.id)]))} className="h-[15px] w-[15px] accent-tinta" />
              </th>
              <th className={`${TH} w-[92px] !text-center`}>Imagem</th>
              <th className={`${TH} w-[280px]`}>Detalhes</th>
              <th className={`${TH} w-[110px]`}>Status</th>
              <th className={`${TH} w-[100px]`}>Estoque</th>
              <th className={`${TH} w-[190px]`}>Tarifas e custos</th>
              <th className={`${TH} w-[175px]`}>Precificação</th>
              <th className={`${TH} w-[66px] !text-center`}>Proc.</th>
              <th className={`${TH} w-[66px] !text-center`}>Editar</th>
            </tr>
          </thead>
          <tbody>
            {rascunhos.map((r) => {
              const res = resultados.get(r.id);
              return (
                <tr key={r.id} className={marcados.has(r.id) ? "bg-[#fdf9f0]" : ""}>
                  <td className={TD}>
                    <input type="checkbox" aria-label="Marcar rascunho" checked={marcados.has(r.id)} disabled={!podeMexer} onChange={() => marcar(r.id)} className="h-[15px] w-[15px] accent-tinta" />
                  </td>
                  <td className={`${TD} text-center`}>
                    <div className="flex justify-center"><Foto src={capa} tamanho={50} /></div>
                    <span className="mt-1 block text-center font-mono text-[10px] text-suave">{codigo}</span>
                  </td>
                  <td className={TD}>
                    <div className="text-[12.5px] leading-[1.3]">{r.titulo}</div>
                    {categoria && <div className="mt-[3px] text-[11px] text-suave">{categoria}</div>}
                    <div className="mt-1 flex items-center gap-[5px] text-[12px] font-semibold">
                      <span className="rounded-[3px] border border-[#e8d79a] bg-[#fff6d9] px-1 py-[1px] text-[9px] font-bold tracking-[0.06em] text-[#7a5c00]">ML</span>
                      Mercado Livre - {r.conta}
                    </div>
                    <div className="mt-[3px] font-mono text-[11px] text-suave">SKU: {codigo}</div>
                    <div className="mt-[6px] flex flex-wrap gap-1">
                      {["Simples", r.tipo_anuncio === "gold_pro" ? "Premium" : "Clássico", "Rascunho"].map((e) => (
                        <span key={e} className="rounded border border-linha bg-fundo px-[6px] py-[2px] text-[10px] text-suave">{e}</span>
                      ))}
                    </div>
                  </td>
                  <td className={TD}>
                    <span className="inline-block whitespace-nowrap rounded-full border border-linha bg-fundo px-[9px] py-[3px] text-[10.5px] font-semibold text-suave">Não publicado</span>
                    {r.ultimo_erro && !res && <span className="mt-1 block text-[10.5px] font-semibold text-critico">{r.ultimo_erro}</span>}
                    {res && <span className={`mt-1 block text-[10.5px] font-semibold ${res.ok ? "text-ok" : "text-critico"}`}>{res.motivo}</span>}
                  </td>
                  <td className={TD}>
                    {r.estoque ? <span className="font-mono text-[12.5px]">{r.estoque}</span> : <span className="text-[12px] font-medium text-critico">Sem estoque</span>}
                  </td>
                  <td className={TD}><span className="text-[11.5px] text-suave">—</span></td>
                  <td className={TD}>
                    <div className="flex justify-between gap-[10px] text-[11.5px]">
                      <span className="text-suave">Preço:</span>
                      <span className="whitespace-nowrap font-semibold tabular-nums">{reais(r.preco)}</span>
                    </div>
                  </td>
                  <td className={`${TD} text-center`}>
                    <span className="inline-grid h-[19px] w-[19px] place-items-center rounded-full bg-[#c4c0b6] text-[11px] font-bold text-white">–</span>
                  </td>
                  <td className={`${TD} text-center`}>
                    <button type="button" onClick={() => setEditando({ id: r.id, conta: r.conta, rascunho: true })} className="rounded-lg border border-linha bg-superficie px-[10px] py-[5px] text-[11.5px] font-medium text-tinta">
                      editar
                    </button>
                  </td>
                </tr>
              );
            })}
            {linhas.length === 0 && rascunhos.length === 0 && (
              <tr>
                <td colSpan={9} className={`${TD} py-8 text-center text-[13px] text-suave`}>
                  Nenhum anúncio com o SKU {codigo} nas contas conectadas.
                </td>
              </tr>
            )}
            {linhas.map((a) => {
              const st = STATUS[a.status] ?? [a.status, "border-linha bg-fundo text-suave"];
              const etqs = [
                a.tem_variacoes ? "Com variação" : "Simples",
                a.tipo_anuncio === "gold_pro" ? "Premium" : a.tipo_anuncio === "gold_special" ? "Clássico" : a.tipo_anuncio,
                a.catalogo ? "Catálogo" : null,
                a.logistica === "fulfillment" ? "Full" : a.frete_modo ? a.frete_modo.toUpperCase() : null,
              ].filter(Boolean) as string[];
              return (
                <tr key={a.id} className={marcados.has(a.id) ? "bg-[#fdf9f0]" : ""}>
                  <td className={TD}>
                    <input type="checkbox" aria-label={`Marcar ${a.id}`} checked={marcados.has(a.id)} disabled={!podeMexer} onChange={() => marcar(a.id)} className="h-[15px] w-[15px] accent-tinta" />
                  </td>
                  <td className={`${TD} text-center`}>
                    <div className="flex justify-center"><Foto src={a.foto_url} tamanho={50} /></div>
                    <a
                      href={a.permalink ?? `https://produto.mercadolivre.com.br/${a.id.replace(/^MLB/, "MLB-")}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Abrir no Mercado Livre"
                      className="mt-1 block text-center font-mono text-[10px] text-[#1d4466] underline decoration-dotted underline-offset-2 hover:decoration-solid"
                    >
                      {a.id}
                    </a>
                    <span
                      className={`mt-[3px] block text-center text-[9.5px] font-bold uppercase tracking-[0.05em] ${
                        a.origem_fotos === "anuncio" ? "text-[#7a3b9a]" : a.origem_fotos === "conta" ? "text-[#1d4466]" : "text-[#a29e94]"
                      }`}
                    >
                      fotos {a.origem_fotos === "anuncio" ? "do anúncio" : a.origem_fotos === "conta" ? "da conta" : "padrão"}
                    </span>
                    {a.vendidos !== null && <span className="mt-1 block text-center font-mono text-[10px] text-suave">Vendas {a.vendidos}</span>}
                  </td>
                  <td className={TD}>
                    <div className="text-[12.5px] leading-[1.3]">
                      {a.permalink ? <a href={a.permalink} target="_blank" rel="noreferrer" className="text-tinta">{a.titulo}</a> : a.titulo}
                    </div>
                    {a.categoria && <div className="mt-[3px] text-[11px] text-suave">{a.categoria}</div>}
                    <div className="mt-1 flex items-center gap-[5px] text-[12px] font-semibold">
                      <span className="rounded-[3px] border border-[#e8d79a] bg-[#fff6d9] px-1 py-[1px] text-[9px] font-bold tracking-[0.06em] text-[#7a5c00]">ML</span>
                      Mercado Livre - {a.conta}
                    </div>
                    <div className="mt-[3px] font-mono text-[11px] text-suave">SKU: {codigo}</div>
                    <div className="mt-[6px] flex flex-wrap gap-1">
                      {etqs.map((e) => (
                        <span key={e} className="rounded border border-linha bg-fundo px-[6px] py-[2px] text-[10px] text-suave">{e}</span>
                      ))}
                    </div>
                  </td>
                  <td className={TD}>
                    <span className={`inline-block whitespace-nowrap rounded-full border px-[9px] py-[3px] text-[10.5px] font-semibold ${st[1]}`}>{st[0]}</span>
                    {(a.sub_status ?? []).map((x) => (
                      <span key={x} className="mt-1 block text-[10.5px] text-suave">{SUB_STATUS[x] ?? x}</span>
                    ))}
                    {resultados.get(a.id) && (
                      <span className={`mt-1 block text-[10.5px] font-semibold ${resultados.get(a.id)!.ok ? "text-ok" : "text-critico"}`}>
                        {resultados.get(a.id)!.motivo}
                      </span>
                    )}
                  </td>
                  <td className={TD}>
                    {a.estoque ? (
                      <span className="font-mono text-[12.5px]">{a.estoque}</span>
                    ) : (
                      <span className="text-[12px] font-medium text-critico">Sem estoque</span>
                    )}
                  </td>
                  <td className={TD}>
                    <div className="text-[11.5px] leading-[1.75]">
                      {["Comissão:", "Custo de envio:", "Impostos:", "Custo médio do produto:", "Custo total da venda:"].map((r) => (
                        <div key={r} className="flex justify-between gap-[10px]">
                          <span className="text-suave">{r}</span>
                          <span className="font-semibold">—</span>
                        </div>
                      ))}
                    </div>
                  </td>
                  <td className={TD}>
                    <div className="text-[11.5px] leading-[1.75]">
                      <div className="flex justify-between gap-[10px]">
                        <span className="text-suave">Preço:</span>
                        <span className="whitespace-nowrap font-semibold tabular-nums">{reais(a.preco)}</span>
                      </div>
                    </div>
                  </td>
                  <td className={`${TD} text-center`}>
                    <span className="inline-grid h-[19px] w-[19px] place-items-center rounded-full bg-[#c4c0b6] text-[11px] font-bold text-white">–</span>
                  </td>
                  <td className={`${TD} text-center`}>
                    <button
                      type="button"
                      onClick={() => setEditando({ id: a.id, conta: a.conta, rascunho: false })}
                      className="rounded-lg border border-linha bg-superficie px-[10px] py-[5px] text-[11.5px] font-medium text-tinta"
                    >
                      editar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editando && (
        <EditorAnuncio
          skuId={skuId}
          anuncioId={editando.id}
          conta={editando.conta}
          valoresDoProduto={valoresDoProduto}
          podeMexer={podeMexer}
          rascunho={editando.rascunho}
          escritaLigada={escritaLigada}
          fechar={() => setEditando(null)}
        />
      )}
      <div className="flex flex-wrap items-center gap-[14px] border-t border-linha bg-fundo px-5 py-[9px] text-[12px] text-suave">
        <span className="ml-auto">
          {plural(linhas.length, "anúncio", "anúncios")}
          {rascunhos.length ? ` · ${plural(rascunhos.length, "rascunho", "rascunhos")}` : ""}
        </span>
      </div>
    </>
  );
}
