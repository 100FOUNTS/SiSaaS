// La forma exacta que llego a produccion en the field run: un mock cableado a una superficie de
// usuario sin ninguna historia que lo retire. Nadie prometio nada, asi que nadie fallo —
// y el nombre de una persona inventada se mostro en todas las pantallas privadas.
import { MOCK_USER } from "@/lib/mock-data"

export default function Sidebar() {
  return <p>{MOCK_USER.name}</p>
}
