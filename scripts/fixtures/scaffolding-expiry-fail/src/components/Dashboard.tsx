// El control POSITIVO de la fixture: esta forma es correcta y NO se marca. Sin ella, un
// check que refusara todo import de andamiaje pasaria la fixture igual y se leeria como si
// discriminara — que es el modo de fallo que este proyecto persiguio todo el dia.
// retired-by: UI-02
import { MOCK_CASE } from "@/lib/mock-data"

export default function Dashboard() {
  return <p>{MOCK_CASE.id}</p>
}
