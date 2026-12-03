"use client";

import { useActionState } from "react";
import Link from "next/link";
import { lancarPlanilha, previaPlanilha, type EstadoPlanilha } from "./acoes";

const FALHAS: Record<string, string> = {
  sem_arquivo: "Escolha o arquivo da planilha.",
  arquivo_grande: "O arquivo passa de 4 MB. Exporte só as colunas de código e quantidade.",
  planilha_vazia: "Não achei nenhuma linha com código nessa planilha.",
  sem_permissao: "Seu perfil não pode lançar no estoque.",
  observacao_obrigatoria: "Escreva a observação: ela vai em todas as linhas lançadas.",
  planilha_com_erros: "Corrija os códigos repetidos e as quantidades inválidas antes de lançar.",
  nada_para_lancar: "Nenhum código da planilha existe no catálogo.",
  tipo_invalido: "Escolha Balanço ou Entrada.",
};

function textoFalha(f?: string) {
  if (!f) return null;
  if (f.startsWith("erro:")) return `Não deu certo: ${f.slice(5)}`;
  return FALHAS[f] ?? "Não foi possível concluir.";
}

/**
 * Importar planilha de estoque: escolher → prévia → lançar.
 *
 * A prévia mostra o que casou, o que não existe no catálogo, o que está
 * repetido e o que tem quantidade inválida. O botão de lançar só aparece
 * quando não há erro que trave.
 */
export function Importador() {
  const [previa, pedirPrevia, lendo] = useActionState<EstadoPlanilha, FormData>(previaPlanilha, {
    etapa: "escolher",
  });
  const [lancado, lancar, lancando] = useActionState<EstadoPlanilha, FormData>(
    (_a, fd) => lancarPlanilha(previa, fd),
    { etapa: "escolher" },
  );

  const p = previa.previa;
  const travado = !!p && (p.repetidos.length > 0 || p.invalidos.length > 0 || p.casaram === 0);

  if (lancado.etapa === "lancado") {
    return (
      <div className="m-5 max-w-[680px] rounded-[11px] border border-ok-linha bg-ok-bg px-5 py-4 text-[13px] leading-relaxed text-ok">
        <b className="font-semibold">Planilha lançada.</b> {lancado.lancados}{" "}
        {lancado.lancados === 1 ? "produto mudou" : "produtos mudaram"} de saldo
        {previa.tipo === "balanco" && " — os que já batiam com a planilha não geraram lançamento"}.
        <div className="mt-3 flex gap-4">
          <Link href="/estoque" className="font-semibold underline">ver o saldo</Link>
          <Link href="/estoque?aba=movimentos" className="underline">ver os movimentos</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-5">
      <form action={pedirPrevia} className="max-w-[680px] rounded-[11px] border border-linha bg-superficie">
        <div className="border-b border-linha-suave bg-fundo px-4 py-[10px] text-[11px] font-semibold uppercase tracking-[0.11em] text-suave">
          1 · A planilha
        </div>
        <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2">
          <label className="flex flex-col gap-[6px] sm:col-span-2">
            <span className="text-[12px] font-semibold text-suave">Arquivo (.xlsx ou .csv)</span>
            <input name="arquivo" type="file" accept=".xlsx,.csv" className="text-[13px]" />
            <span className="text-[11.5px] text-suave">
              Precisa de uma coluna de código e uma de quantidade. Se a primeira linha tiver
              &quot;Código&quot; e &quot;Quantidade&quot; (ou &quot;Estoque&quot;), eu acho as colunas sozinho; sem cabeçalho,
              vale coluna A = código e coluna B = quantidade.
            </span>
          </label>
          <label className="flex flex-col gap-[6px]">
            <span className="text-[12px] font-semibold text-suave">Tipo</span>
            <select name="tipo" defaultValue={previa.tipo ?? "balanco"} className="rounded-lg border border-linha bg-superficie px-3 py-[8px] text-[13px]">
              <option value="balanco">Balanço — a planilha diz quanto tem</option>
              <option value="entrada">Entrada — a planilha diz quanto chegou</option>
            </select>
          </label>
          <label className="flex flex-col gap-[6px]">
            <span className="text-[12px] font-semibold text-suave">Observação</span>
            <input name="observacao" defaultValue={previa.observacao ?? ""} placeholder="ex.: saldo do galpão conferido em 03/12" className="rounded-lg border border-linha bg-superficie px-3 py-[8px] text-[13px]" />
          </label>
        </div>
        <div className="flex items-center gap-3 border-t border-linha-suave px-4 py-3">
          <button type="submit" disabled={lendo} className="rounded-lg border border-tinta px-4 py-[8px] text-[12.5px] font-semibold disabled:opacity-60">
            {lendo ? "Lendo a planilha…" : "Ver a prévia"}
          </button>
          <span className="text-[11.5px] text-suave">A prévia não lança nada.</span>
        </div>
        {previa.etapa === "escolher" && previa.falha && (
          <p className="m-0 border-t border-critico-linha bg-critico-bg px-4 py-3 text-[12.5px] font-semibold text-critico">
            {textoFalha(previa.falha)}
          </p>
        )}
      </form>

      {previa.etapa === "previa" && p && (
        <form action={lancar} className="max-w-[680px] overflow-hidden rounded-[11px] border border-linha bg-superficie">
          <div className="border-b border-linha-suave bg-fundo px-4 py-[10px] text-[11px] font-semibold uppercase tracking-[0.11em] text-suave">
            2 · Antes de lançar — {previa.arquivo} · {previa.tipo === "balanco" ? "Balanço" : "Entrada"}
          </div>
          <Linha rotulo={`Linhas lidas da planilha`} valor={previa.totalLinhas ?? 0} />
          <Linha rotulo="Códigos que casaram com o catálogo" valor={p.casaram} />
          <Linha rotulo="Total de peças nas linhas que casaram" valor={p.totalPecas} />
          <Linha rotulo="Produtos do catálogo fora da planilha — ficam como estão" valor={p.foraDaPlanilha} />
          <Lista rotulo="Códigos que não existem no catálogo — não entram" itens={p.naoExistem} tom="atencao" />
          <Lista rotulo="Códigos repetidos na planilha — travam o lançamento" itens={p.repetidos} tom="critico" />
          <Lista rotulo={`Quantidade inválida${previa.tipo === "entrada" ? " (entrada não aceita zero)" : ""} — trava o lançamento`} itens={p.invalidos} tom="critico" />

          <div className="flex flex-col gap-2 border-t border-linha-suave px-4 py-3">
            <label className="flex flex-col gap-[6px]">
              <span className="text-[12px] font-semibold text-suave">Observação — vai em todas as linhas</span>
              <input name="observacao" defaultValue={previa.observacao ?? ""} className="rounded-lg border border-linha bg-superficie px-3 py-[8px] text-[13px]" />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={travado || lancando} className="rounded-lg bg-tinta px-4 py-[8px] text-[12.5px] font-semibold text-superficie disabled:opacity-50">
                {lancando ? "Lançando…" : `Lançar ${p.casaram} ${p.casaram === 1 ? "produto" : "produtos"}`}
              </button>
              {travado && (
                <span className="text-[12px] font-semibold text-critico">
                  {p.casaram === 0 ? "Nenhum código casou." : "Corrija os erros em vermelho na planilha e veja a prévia de novo."}
                </span>
              )}
            </div>
            {lancado.falha && <p className="m-0 text-[12.5px] font-semibold text-critico">{textoFalha(lancado.falha)}</p>}
            <p className="m-0 text-[11.5px] leading-relaxed text-suave">
              {previa.tipo === "balanco"
                ? "Balanço lança a diferença para cada produto ficar com o número da planilha. Importar a mesma planilha de novo não muda nada."
                : "Entrada soma a quantidade ao saldo. Importar a mesma planilha de novo soma de novo."}
            </p>
          </div>
        </form>
      )}
    </div>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="flex justify-between gap-3 border-t border-linha-suave px-4 py-[9px] text-[12.5px] first-of-type:border-t-0">
      <span>{rotulo}</span>
      <b className="font-mono font-semibold tabular-nums">{valor.toLocaleString("pt-BR")}</b>
    </div>
  );
}

function Lista({ rotulo, itens, tom }: { rotulo: string; itens: string[]; tom: "critico" | "atencao" }) {
  if (!itens.length) return null;
  return (
    <div className={`border-t border-linha-suave px-4 py-[9px] text-[12.5px] ${tom === "critico" ? "text-critico" : "text-atencao"}`}>
      <div className="flex justify-between gap-3">
        <span>{rotulo}</span>
        <b className="font-mono font-semibold tabular-nums">{itens.length}</b>
      </div>
      <div className="mt-1 font-mono text-[11px] leading-relaxed">{itens.slice(0, 60).join(" · ")}{itens.length > 60 ? ` · e mais ${itens.length - 60}` : ""}</div>
    </div>
  );
}
