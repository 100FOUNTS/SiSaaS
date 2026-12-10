// La segunda direccion, que es la que atrapa el SILENCIO: aca si hubo promesa, y la
// historia que la hizo ya cerro con el mock todavia cableado. Alguien dijo que lo iba a
// retirar y cerro sin hacerlo — exactamente el vencimiento que el check tiene que ver.
// retired-by: UI-01
import { MOCK_PROFILE } from "@/lib/mock-data"

export default function Profile() {
  return <p>{MOCK_PROFILE.occupation}</p>
}
