// Áreas de atuação do perfil público da fisioterapeuta.
// Guardadas em `especialidades` como lista separada por vírgula
// (nenhum nome abaixo contém vírgula), na ordem em que foram marcadas:
// a primeira marcada vira a `chamada` do perfil.
export const AREAS_ATUACAO = [
  'Fisioterapia Ortopédica e Traumatológica',
  'Fisioterapia Neurológica Adulto',
  'Fisioterapia Neuropediátrica',
  'Fisioterapia Geriátrica',
  'Fisioterapia Cardiorrespiratória',
  'Fisioterapia Pélvica',
  'Fisioterapia em Saúde da Mulher',
  'Fisioterapia Dermato-funcional',
  'Fisioterapia Esportiva',
  'Pilates Clínico',
  'Reabilitação Vestibular',
  'Fisioterapia em Dor Crônica',
  'Fisioterapia Domiciliar (Home Care)',
] as const;

export function separarAreas(especialidades: string | null | undefined): string[] {
  if (!especialidades) return [];
  const vistas = new Set<string>();
  return especialidades
    .split(',')
    .map((area) => area.trim())
    .filter((area) => {
      if (!area || vistas.has(area)) return false;
      vistas.add(area);
      return true;
    });
}

export function chamadaDasAreas(areas: string[]): string {
  return areas[0] ?? '';
}
