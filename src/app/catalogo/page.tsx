import { redirect } from "next/navigation";
import { Casca } from "@/components/casca";
import { criarClienteServidor } from "@/lib/supabase/server";
import { ListaCatalogo } from "./lista";
import { Ignorados } from "./ignorados";

export const metadata = { title: "Catálogo — ZYNTRA" };

/**
 * O catálogo virou frente própria, ao lado de Expedição e Logística.
 *
 * Dentro de Integração ele não cabia: Integração é o que se configura uma vez
 * — contas, impressoras, depósito. O catálogo é consultado toda semana, tem
 * milhares de linhas e é onde se descobre que um produto não pode ser bipado.
 * Isso é trabalho, não configuração.
 */
export default async function PaginaCatalogo({
  searchParams,
}: {
  searchParams: Promise<{
    busca?: string;
    pagina?: string;
    filtro?: string;
    resultado?: string;
    restaurados?: string;
    lidos?: string;
    criados?: string;
    casados?: string;
    sem_codigo?: string;
    repetidos?: string;
    apagados?: string;
    bloqueados?: string;
    eans?: string;
    conta?: string;
  }>;
}) {
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/entrar?destino=/catalogo");

  const p = await searchParams;
  const filtro = p.filtro ?? "todos";

  const { data: resumo } = await supabase.from("catalogo_resumo").select("*").maybeSingle();

  const r = (resumo ?? null) as {
    total: number;
    com_bling: number;
    sem_bling: number;
    com_ean: number;
    sem_ean: number;
    sem_ean_no_bling: number;
    sem_foto: number;
    ultima_sincronizacao: string | null;
  } | null;

  return (
    <Casca frente="catalogo" email={user.email ?? "sem e-mail"}>
      <div className="flex flex-1 flex-col bg-superficie">
        {filtro === "ignorados" ? (
          <Ignorados resultado={p.resultado} />
        ) : (
        <ListaCatalogo
          busca={p.busca}
          pagina={p.pagina}
          filtro={filtro}
          conta={p.conta}
          resumo={r}
          resultado={p.resultado}
          numeros={p}
        />
        )}
      </div>
    </Casca>
  );
}
