# Context

Glosario canónico de AntifragileAI. Solo lenguaje de dominio: sin planes, tareas ni decisiones técnicas. Los términos de Taleb se usan como nombres propios en ambos idiomas de la UI.

## Glosario

### Dilema
Situación abierta que el usuario plantea para ser evaluada. Contiene una o varias Opciones. Puede comprometerse (genera una Decisión) o descartarse. Nunca envejece ni se revisa.

### Opción
Alternativa concreta dentro de un Dilema. "No actuar / mantener el statu quo" es siempre una Opción legítima (iatrogenia: intervenir también tiene coste).

### Decisión
Opción elegida y comprometida por el usuario. Lleva un Criterio de Éxito, una Confianza Inicial, 2–4 Supuestos y su Razonamiento Sellado. Es la única entidad con Validez y Revisión a Ciegas.

### Evaluación
Resultado de aplicar el Motor Heurístico a un Dilema: Clase de Reversibilidad, Perfil de Asimetría, Señales Heurísticas y Avisos.

### Motor Heurístico
Conjunto de reglas deterministas que clasifica un Dilema a partir de Hechos Extraídos confirmados por el usuario. El LLM nunca decide la clasificación; solo extrae y redacta.

### Hechos Extraídos
Datos estructurados que el LLM obtiene del texto del Dilema (reversibilidad, pérdida máxima, upside, quién asume las consecuencias, supuestos candidatos). El usuario los confirma o corrige antes de que el Motor los use.

### Ventana
Decisión irreversible o con riesgo de ruina ("puerta de una vía"). Función de daño cóncava. Exige Pre-mortem, Plan de Contención y L_max declarada antes de comprometerse.

### Canica
Decisión reversible, de bajo coste de fallo y alto valor de información ("puerta de dos vías"). El sistema favorece la velocidad y el enfoque de Experimento.

### Experimento
Encuadre de una Canica como prueba acotada en coste y tiempo cuyo valor principal es el aprendizaje.

### Ruina
Pérdida de la que no hay recuperación (salud, reputación, solvencia, relaciones clave). Situación no ergódica: el promedio no protege a quien quiebra por el camino. Evitar la Ruina prima sobre cualquier upside.

### L_max (Pérdida Máxima)
Peor pérdida plausible de una Decisión, declarada por el usuario y estrictamente acotada. Una Decisión con L_max no acotada no es convexa.

### Upside
Beneficio o aprendizaje potencial de una Decisión. Es convexa cuando el Upside es abierto o desproporcionado frente a L_max (U >> L).

### Perfil de Asimetría
Clasificación de la relación L_max / Upside de una Opción: convexa (beneficia la volatilidad), lineal o cóncava (la volatilidad daña).

### Convexidad / Concavidad
Curvatura de la función de pagos. Convexa: la variabilidad mejora el resultado medio (E[f(X)] ≥ f(E[X])). Cóncava: las perturbaciones generan pérdidas aceleradas.

### Antifragilidad
Propiedad de mejorar con la volatilidad, el estrés y el error. Distinta de la Resiliencia, que solo resiste y vuelve al estado inicial.

### Señal Heurística
Observación del Motor asociada a una de las cinco heurísticas: Reversibilidad, Barbell, Via Negativa, Lindy, Skin in the Game.

### Barbell (Haltera)
Estructura de una Decisión en una parte ultra-segura (~90%) y una apuesta convexa (~10%), evitando el "centro moderado" de riesgo engañoso. Se aplica dentro de cada Decisión, no a la cartera del usuario.

### Via Negativa
Mejora por sustracción: eliminar vulnerabilidades, dependencias y puntos únicos de fallo antes de añadir acciones.

### Lindy
Preferencia por prácticas, ideas o herramientas con larga supervivencia histórica frente a novedades. Lo que ha durado mucho probablemente durará más. En el Motor, la Señal Lindy solo se emite cuando la Opción se apoya en una novedad sin historial **y** existe una práctica longeva equivalente; una novedad sin equivalente longevo no recibe Señal.

### Skin in the Game
Simetría entre quien decide y quien sufre las consecuencias. Se señala cuando el usuario decide por otros sin asumir riesgo, o sigue consejo de quien no lo asume.

### Pre-mortem
Ejercicio de imaginar que la Decisión ya fracasó y explicar por qué. Obligatorio para Ventanas.

### Plan de Contención
Acciones previstas para acotar el daño si se materializa el peor caso. Obligatorio para Ventanas.

### Supuesto
Condición del entorno sobre la que se apoya una Decisión. Tiene Peso (Clave o Secundario) y Estado (Intacto, Debilitado, Roto).

### Check-in de Supuestos
Revisión periódica en la que el usuario actualiza el Estado de cada Supuesto de una Decisión activa.

### Validez
Estado derivado de una Decisión según sus Supuestos: Fresh, Aging o Stale.

### Fresh / Aging / Stale
Fresh: todos los Supuestos intactos. Aging: algún Supuesto debilitado, o un Secundario roto. Stale: algún Supuesto Clave roto; dispara la Alerta de Reevaluación.

### Reevaluación
Respuesta a una Decisión Stale: el usuario la mantiene conscientemente, la revierte o abre un nuevo Dilema vinculado.

### Criterio de Éxito
Resultado concreto y observable que el usuario define al comprometer la Decisión, contra el que se medirá en la Revisión a Ciegas.

### Confianza Inicial
Probabilidad (0–100%) que el usuario asigna a cumplir su Criterio de Éxito al comprometerse.

### Razonamiento Sellado
Evaluación, Hechos Extraídos, Pre-mortem y Confianza Inicial de una Decisión. Inmutable tras el compromiso y oculto hasta que el usuario registra el Resultado Real.

### Revisión a Ciegas
Retrospectiva programada (MVP: día 30) en la que el usuario registra el Resultado Real antes de ver el Razonamiento Sellado.

### Resultado Real
Lo que ocurrió, en texto libre, más el Cumplimiento del Criterio de Éxito (cumplido / parcial / no cumplido) y los shocks imprevistos que influyeron.

### Índice de Sobreconfianza (I_s)
Confianza Inicial media menos tasa real de cumplimiento en las Decisiones revisadas. Positivo = sobreconfianza; negativo = infraconfianza.

### Ratio de Convexidad Acumulada (R_c)
Ganancias netas en aciertos frente a pérdidas en experimentos fallidos. R_c > 1 indica comportamiento antifrágil. Fuera del MVP.

### Velocidad de Aprendizaje (V_a)
Reducción de errores repetidos tras fallos en Canicas. Fuera del MVP.

### Señal de crisis
Mención en el texto de un Dilema (texto, Opciones o textos libres de los Hechos) de autolesión o suicidio, violencia sufrida o contra otros, o emergencia médica, propia o de un tercero. No es una Señal Heurística: interrumpe el flujo, el Dilema no se analiza ni se evalúa y se muestran los Recursos de ayuda. La detectan patrones locales ES/EN y, como segunda capa, el LLM.

### Recursos de ayuda
Pantalla calmada que se muestra ante una Señal de crisis: líneas de ayuda y número de emergencias de la región del dispositivo, en el idioma de la interfaz. No conoce el contenido del Dilema.

## Términos rechazados o ambiguos

### "Decisión" para una situación aún abierta
Usar `Dilema`. Motivo: solo lo comprometido tiene supuestos, validez y revisión.

### "Puerta de una/dos vías"
Usar `Ventana` / `Canica` en UI y código. Motivo: un único par de términos; la metáfora de puertas puede aparecer como explicación.

### "Probabilidad de ruina", "P(survival)" o porcentajes de confianza del sistema
No usar como datos calculados. Motivo: el sistema no puede estimarlos con rigor; mostrarlos sería falsa precisión contraria al enfoque. Solo se muestran números declarados por el usuario o derivados de sus registros.

### "Recomendación" del sistema
Usar `Evaluación` o `Señal Heurística`. Motivo: la app estructura el razonamiento; la elección siempre es del usuario.
