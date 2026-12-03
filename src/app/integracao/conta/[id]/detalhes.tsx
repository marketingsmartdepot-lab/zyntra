import { conectarConta } from "../../ml-acoes";
import { retomarEmissao } from "../../contas-acoes";
import { salvarIntegracao } from "./acoes";
import { Chave } from "./chave";

export type ContaDetalhe = {
  id: string;
  apelido: string;
  ref_externa: string | null;
  situacao: string;
  ultimo_erro: string | null;
  entra_na_esteira: boolean;
  importar_desde: string | null;
  importacao_pausada_em: string | null;
  importacao_pausa_motivo: string | null;
  emissao_automatica: boolean;
  emissao_pausada_em: string | null;
  emissao_pausa_motivo: string | null;
  baixa_estoque_automatica: boolean;
  empresa_emissora_id: string | null;
  empresas: { razao_social: string; faturador_situacao: string } | null;
  pools_estoque: { nome: string } | null;
  canais: { nome: string; entra_na_esteira: boolean } | null;
};

const FATURADOR: Record<string, [string, string]> = {
  nao_configurado: ["Não configurado", "border-critico-linha bg-critico-bg text-critico"],
  em_teste: ["Em teste", "border-atencao-linha bg-atencao-bg text-atencao"],
  ativo: ["Ativo", "border-ok-linha bg-ok-bg text-ok"],
  pausado: ["Pausado", "border-critico-linha bg-critico-bg text-critico"],
};

const SELO = "inline-block rounded-full border px-[9px] py-[2px] text-[11px] font-semibold";
const ROT = "mb-[6px] block text-[12.5px] text-suave";
const CAMPO = "mb-4";
const ENTRADA = "w-full max-w-[340px] rounded-[7px] border border-linha bg-superficie px-[11px] py-2 text-[13px] outline-none focus:border-tinta disabled:bg-[#f1efea]";
const OBS = "mt-[5px] max-w-[560px] text-[11.5px] leading-[1.5] text-suave";

function Secao({ titulo }: { titulo: string }) {
  return (
    <div className="mb-[18px] mt-[26px] flex items-center gap-[14px] first:mt-1">
      <h2 className="m-0 whitespace-nowrap text-[17px] font-semibold">{titulo}</h2>
      <hr className="m-0 flex-1 border-0 border-t border-linha" />
    </div>
  );
}

/**
 * A aba Detalhes da conta: tudo o que antes ficava na tabela larga da
 * Conexão das contas, em seções como as da Lexos, com um Salvar só.
 */
export function Detalhes({
  c,
  empresas,
  podeMexer,
}: {
  c: ContaDetalhe;
  empresas: { id: string; nome_curto: string | null; razao_social: string }[];
  podeMexer: boolean;
}) {
  const fora = c.canais?.entra_na_esteira === false;
  const desde = c.importar_desde ? new Date(c.importar_desde).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) : "";
  const fat = FATURADOR[c.empresas?.faturador_situacao ?? "nao_configurado"] ?? FATURADOR.nao_configurado;
  const travado = !podeMexer;

  return (
    <form id="form-integracao" action={salvarIntegracao.bind(null, c.id)} className="max-w-[1100px] bg-superficie px-5 pb-10 pt-[22px]">
      <input type="hidden" name="conta" value={c.id} />

      <Secao titulo="Configurações iniciais" />
      <div className={CAMPO}>
        <Chave nome="habilitada" rotulo="Habilitar integração" ligada={!c.importacao_pausada_em} travada={travado} pedeMotivo />
        <p className={OBS}>
          {c.importacao_pausada_em
            ? `Pausada${c.importacao_pausa_motivo ? `: ${c.importacao_pausa_motivo}` : ""}. A conta segue conectada; ligar volta a trazer os pedidos.`
            : "Desligada, a conta para de trazer pedidos, sem desconectar do Mercado Livre."}
        </p>
      </div>
      <div className={CAMPO}>
        <span className={ROT}>Nome da integração</span>
        <input className={ENTRADA} value={`${c.canais?.nome ?? "Mercado Livre"} - ${c.apelido}`} disabled readOnly />
        <p className={OBS}>O apelido vem da própria conta no Mercado Livre.</p>
      </div>
      <div className={CAMPO}>
        <span className={ROT}>Importar pedidos a partir de</span>
        <input type="date" name="desde" defaultValue={desde} disabled={travado} className={`${ENTRADA} font-mono`} />
        <p className={OBS}>Pedido criado antes desta data não entra. Vazio: valem só os últimos 7 dias.</p>
      </div>

      <Secao titulo="Autenticação da plataforma integrada" />
      <div className={CAMPO}>
        <span className={ROT}>Login Mercado Livre</span>
        <div className="flex flex-wrap items-center gap-[10px]">
          <input className={`${ENTRADA} !max-w-[500px]`} value={`${c.apelido}${c.ref_externa ? ` · ${c.ref_externa}` : ""}`} disabled readOnly />
          {podeMexer && (
            <button type="submit" formAction={conectarConta} className="rounded-lg border border-[#1d6fb8] bg-[#1d6fb8] px-4 py-2 text-[13px] font-semibold text-white">
              Reconectar
            </button>
          )}
          {c.situacao === "conectada" ? (
            <span className={`${SELO} border-ok-linha bg-ok-bg text-ok`}>Conectada</span>
          ) : (
            <span className={`${SELO} border-critico-linha bg-critico-bg text-critico`}>{c.situacao === "erro" ? "Com erro" : "Desconectada"}</span>
          )}
        </div>
        {c.situacao !== "conectada" && c.ultimo_erro && <p className={OBS}>{c.ultimo_erro}</p>}
      </div>

      <Secao titulo="Configurações de loja" />
      <div className={CAMPO}>
        <span className={ROT}>Empresa emissora — quem fatura os pedidos desta conta</span>
        <select name="empresa" defaultValue={c.empresa_emissora_id ?? ""} disabled={travado} className={ENTRADA}>
          <option value="">— sem emissora —</option>
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>{e.nome_curto ?? e.razao_social}</option>
          ))}
        </select>
        <p className={OBS}>Trocar com pedido no meio do caminho troca o emissor do que ainda não foi emitido. Sem emissora, os pedidos param em Aberto.</p>
      </div>
      <div className={CAMPO}>
        <span className={ROT}>Estoque</span>
        <input className={ENTRADA} value={c.pools_estoque?.nome ?? "—"} disabled readOnly />
      </div>
      <div className={CAMPO}>
        <span className={ROT}>Entra na esteira</span>
        <span className={`${SELO} ${c.entra_na_esteira ? "border-ok-linha bg-ok-bg text-ok" : "border-linha bg-fundo text-suave"}`}>{c.entra_na_esteira ? "Sim" : "Não"}</span>
        <p className={OBS}>{fora ? "Fora da esteira: a mercadoria está no galpão do ML." : "Ligado, os pedidos desta conta passam pela expedição do galpão."}</p>
      </div>

      <Secao titulo="Configurações de etiqueta e nota fiscal" />
      <div className={CAMPO}>
        <span className={ROT}>Faturador do Mercado Livre</span>
        <span className={`${SELO} ${fat[1]}`}>{fat[0]}</span>
      </div>
      <div className={CAMPO}>
        {fora ? (
          <p className="m-0 text-[12.5px] text-suave">Emissão automática do ML — não se aplica.</p>
        ) : c.emissao_pausada_em ? (
          <>
            <span className={`${SELO} border-critico-linha bg-critico-bg text-critico`}>Emissão pausada pelo disjuntor</span>
            {c.emissao_pausa_motivo && <p className={OBS}>{c.emissao_pausa_motivo}</p>}
            {podeMexer && (
              <button type="submit" formAction={retomarEmissao} className="mt-2 rounded-lg border border-critico-linha px-3 py-[6px] text-[12px] font-semibold text-critico">
                Retomar emissão
              </button>
            )}
            <p className={OBS}>Conserte a causa antes. Retomar sem consertar faz a conta pausar de novo em minutos.</p>
          </>
        ) : (
          <>
            <input type="hidden" name="tem_emissao" value="1" />
            <Chave nome="emissao" rotulo="Emitir Nota Fiscal Automaticamente" ligada={c.emissao_automatica} travada={travado} />
            <p className={OBS}>Emitir nota não tem volta: o ML não cancela por API. Ligue uma conta, acompanhe as primeiras notas, depois a próxima.</p>
          </>
        )}
      </div>

      <Secao titulo="Bling" />
      <div className={CAMPO}>
        {fora ? (
          <p className="m-0 text-[12.5px] text-suave">Baixa no Bling — não se aplica.</p>
        ) : (
          <>
            <input type="hidden" name="tem_baixa" value="1" />
            <Chave nome="baixa" rotulo="Baixa no Bling" ligada={c.baixa_estoque_automatica} travada={travado} />
            <p className={OBS}>Ligue só depois que a Lexos parar de mandar os pedidos desta conta. Os dois juntos baixam a mesma peça duas vezes.</p>
          </>
        )}
      </div>
    </form>
  );
}
