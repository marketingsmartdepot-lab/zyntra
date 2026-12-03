import { redirect } from "next/navigation";
import Link from "next/link";
import { Casca } from "@/components/casca";
import { criarClienteServidor } from "@/lib/supabase/server";
import { permissoesDeAgora } from "@/lib/permissoes";
import { Importador } from "./importador";

export const metadata = { title: "Importar planilha de estoque — ZYNTRA" };

/** Importar planilha de estoque, como no Bling: Balanço ou Entrada. */
export default async function PaginaPlanilha() {
  const supabase = await criarClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/entrar?destino=/estoque/planilha");

  const pode = await permissoesDeAgora();

  return (
    <Casca frente="estoque" email={user.email ?? "sem e-mail"}>
      <div className="border-b border-linha bg-superficie px-5 py-4">
        <Link href="/estoque" className="text-[12.5px] text-suave">← voltar para o saldo</Link>
        <h1 className="mt-1 text-[20px] font-bold tracking-[-0.02em]">Importar planilha de estoque</h1>
      </div>
      {pode.has("mexer_estoque") ? (
        <Importador />
      ) : (
        <p className="m-5 text-[13px] text-suave">Seu perfil não pode lançar no estoque.</p>
      )}
    </Casca>
  );
}
