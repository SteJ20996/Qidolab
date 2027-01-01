export const LABELS = {
  home: 'Dale una vuelta', guides: 'Guías de los acertijos', play: 'Juega este acertijo', playNote: 'Gratis, sin registro y sin reloj.',
  puzzle: 'El acertijo', rules: 'Cómo se juega', hints: 'Pistas', hint: 'Pista {n}', solution: 'Solución', reveal: 'Mostrar la solución',
  why: 'Por qué funciona', more: 'Más acertijos', languages: 'Idiomas', breadcrumb: 'Ruta de navegación', contact: '¿Tienes preguntas o sugerencias? Escríbenos a'
};
export const GUIDES = {
  water: {
    name: 'Acertijo de las jarras: mide 5 litros con jarras de 7 y 4',
    title: 'Acertijo de las jarras de agua: 5 litros con 7 y 4',
    description: 'Mide exactamente 5 litros con jarras de 7 y 4 litros sin marcas. Juega en línea el acertijo de las jarras, con reglas, pistas y solución en 8 pasos.',
    puzzle: ['Tienes dos jarras sin marcas: una de 7 litros y otra de 4. Puedes usar toda el agua que quieras. Deja exactamente 5 litros en una de ellas.'],
    rules: ['Puedes llenar cualquier jarra hasta el borde o vaciarla por completo.', 'Al verter una jarra en la otra, sigue hasta que la primera quede vacía o la segunda se llene.', 'No vale detenerse a la mitad ni medir a ojo.'],
    hints: ['Si viertes la jarra llena de 7 litros en la de 4 vacía, quedan exactamente 3 litros. Esas diferencias son tus marcas de medida.', 'El espacio vacío también mide. Cuando la jarra grande ya tiene 4 litros, solo le caben 3 más.'],
    solution: ['Llena la jarra chica. (Grande 0 L, chica 4 L)', 'Viértela en la grande. (4, 0)', 'Llena otra vez la chica. (4, 4)', 'Completa la grande con la chica. Solo caben 3 litros, así que sobra 1. (7, 1)', 'Vacía la grande. (0, 1)', 'Pasa ese litro a la grande. (1, 0)', 'Llena la chica. (1, 4)', 'Viértela en la grande. Ya tienes exactamente 5 litros. (5, 0)'],
    why: ['La jarra chica se llena tres veces y la grande se vacía una: 3 × 4 − 7 = 5. Ocho pasos es el camino más corto posible.', 'Funciona porque 7 y 4 no comparten ningún divisor mayor que 1, así que se puede medir cualquier número entero de litros hasta 7. Con jarras de 8 y 4 litros, cada cantidad sería múltiplo de 4 y nunca llegarías a 5.']
  },
  lights: {
    name: 'Apaga las luces en círculo: seis luces, tres toques',
    title: 'Apaga las luces: acertijo de seis luces en círculo',
    description: 'Seis luces forman un círculo y cada toque cambia tres. Juega en línea este acertijo tipo Lights Out y mira las cuatro soluciones de 3 toques.',
    puzzle: ['Seis luces, numeradas del 1 al 6, forman un círculo. Al empezar están encendidas la 2, la 4 y la 6. Apágalas todas.'],
    rules: ['Al tocar una luz cambian ella y sus dos vecinas: si estaba encendida se apaga, y al revés.', 'El círculo se cierra, así que la 1 y la 6 son vecinas.'],
    hints: ['Tocar dos veces la misma luz no cambia nada. Así que cada luz se toca una vez o ninguna.', 'El orden de los toques no importa. Busca un grupo de luces, no una secuencia.'],
    solution: ['Toca la luz 1. Ahora están encendidas la 1 y la 4.', 'Toca la luz 2. Ahora están encendidas la 2, la 3 y la 4.', 'Toca la luz 3. Las seis quedan apagadas.'],
    why: ['Los toques 1, 2, 3 son una de cuatro soluciones. Las otras son 3, 4, 5, luego 1, 5, 6 y por último 2, 4, 6, que son justo las tres luces encendidas al principio.', 'Como solo importa qué luces tocas, hay 64 casos por revisar y no una lista interminable de secuencias. Tocar juntas la 1, la 2, la 4 y la 5 cambia cada luz un número par de veces y todo queda igual; por eso una solución lleva a las demás.']
  },
  coins: {
    name: '8 monedas y 2 pesadas: encuentra la más pesada',
    title: 'Acertijo de las 8 monedas: halla la pesada en 2 pesadas',
    description: 'Ocho monedas se ven iguales y una pesa más. Encuéntrala con una balanza en solo dos pesadas. Juega en línea y revisa la solución y su porqué.',
    puzzle: ['Ocho monedas se ven idénticas, pero exactamente una pesa más. Tienes una balanza y dos pesadas. Identifica la moneda pesada con certeza.'],
    rules: ['Pon la misma cantidad de monedas en cada plato y pesa.', 'La balanza solo dice qué lado pesa más o si están en equilibrio.', 'Adivinar no cuenta: las pesadas deben descartar todas las demás.'],
    hints: ['Una pesada tiene tres resultados posibles, no dos. ¿Qué sabes cuando hay equilibrio?', 'Si pesas 4 contra 4 quedan cuatro sospechosas, y una sola pesada no puede separar cuatro. Forma grupos de tres o menos.'],
    solution: ['Pesa las monedas 1, 2 y 3 contra la 4, la 5 y la 6. Deja la 7 y la 8 en la mesa.', 'Si un plato pesa más, la moneda está entre esas tres. Pesa dos de ellas entre sí: la que baje es la pesada, y si hay equilibrio es la tercera.', 'Si la primera pesada queda en equilibrio, es la 7 o la 8. Pésalas una contra otra.'],
    why: ['Cada pesada divide a las sospechosas en tres grupos, así que dos pesadas distinguen hasta 3 × 3 = 9 monedas. Con ocho alcanza, y con nueve también.', 'Dividir en 3, 3 y 2 funciona porque cualquier resultado deja como máximo tres sospechosas, justo lo que puede resolver la última pesada.']
  },
  numbers: {
    name: '¿n² + n + 11 siempre es primo? Encuentra el contraejemplo',
    title: '¿n² + n + 11 siempre es primo? Halla un contraejemplo',
    description: 'La fórmula n² + n + 11 da números primos para n = 0 hasta 9. Pruébala en línea, descubre dónde falla y por qué basta un contraejemplo.',
    puzzle: ['Alguien afirma que n² + n + 11 es un número primo para cualquier entero n a partir de 0. Encuentra un valor de n que demuestre lo contrario.'],
    rules: ['Escribe cualquier entero de 0 a 10,000 y verás el resultado exacto.', 'Un número primo es mayor que 1 y solo se divide entre 1 y él mismo.', 'Un solo fallo basta para tirar la afirmación.'],
    hints: ['Los primeros diez valores son 11, 13, 17, 23, 31, 41, 53, 67, 83 y 101. Todos son primos, así que no te detengas pronto.', 'Escribe la fórmula como n(n + 1) + 11. ¿Con qué n la primera parte también sería divisible entre 11?'],
    solution: ['Prueba n = 10.', '10² + 10 + 11 = 121 = 11 × 11, que no es primo.', 'El siguiente valor también falla: n = 11 da 143 = 11 × 13.'],
    why: ['Como n² + n = n(n + 1), toda la expresión es divisible entre 11 cuando n o n + 1 es múltiplo de 11. La primera vez que pasa es con n = 10.', 'La famosa fórmula de Euler, n² + n + 41, se comporta igual: da primos desde n = 0 hasta 39 y falla en n = 40, donde vale 41 × 41. Los ejemplos pueden apoyar una afirmación sobre todos los números, pero solo una demostración la confirma.']
  },
  clock: {
    name: 'Saltos de reloj: ¿a qué números llegas con +4 y +6?',
    title: 'Saltos de reloj: aritmética modular con +4 y +6',
    description: 'Avanza por un reloj de 12 lugares en saltos de 4 o 6. ¿A qué números puedes llegar desde 0? Juega en línea y descubre la regla que lo decide.',
    puzzle: ['Un círculo tiene 12 lugares numerados del 0 al 11. Empieza en 0 y avanza en sentido horario exactamente 4 o 6 lugares cada vez. Elige una meta e intenta caer en ella. Si no puedes, averigua por qué.'],
    rules: ['Cada salto es +4 o +6, siempre en sentido horario.', 'Después del 11 se vuelve a contar desde 0, así que 4 lugares después del 10 está el 2.', 'Algunas metas son imposibles. Descubrir cuáles es parte del acertijo.'],
    hints: ['Anota todos los lugares donde caes. ¿Qué tienen en común esos números?', 'Pasar por el 12 resta un número par. ¿Eso puede convertir una posición par en impar?'],
    solution: ['El 4 es un salto de +4 y el 6 es un salto de +6.', 'El 8 es 4 + 4 y el 10 es 4 + 6.', 'El 2 necesita una vuelta: 4 + 4 + 6 = 14, que son 2 después del 12.', 'Los impares 1, 3, 5, 7, 9 y 11 son imposibles.'],
    why: ['Los saltos de 4 y 6 y la vuelta de 12 son múltiplos de 2. Si empiezas en 0, siempre estarás en una posición par.', 'La regla general usa el máximo común divisor. El de 4, 6 y 12 es 2, así que puedes llegar a los múltiplos de 2 y a nada más. Con un salto de 5 llegarías a todos los lugares.']
  },
  tiles: {
    name: 'El tablero mutilado: 7 fichas de dominó en un tablero de 4 × 4',
    title: 'El tablero mutilado: ¿lo cubren 7 dominós?',
    description: 'A un tablero de 4 × 4 le faltan dos cuadros. ¿Pueden 7 dominós cubrir el resto? Prueba las dos versiones en línea y mira la demostración por colores.',
    puzzle: ['Un tablero de 4 × 4 perdió dos cuadros y quedan 14. Cada dominó cubre dos cuadros que comparten un lado. ¿Pueden 7 dominós cubrir todo lo que queda?', 'Hay dos tableros para probar. A uno le faltan dos esquinas opuestas. Al otro le faltan dos cuadros contiguos.'],
    rules: ['Coloca cada dominó sobre dos cuadros vacíos que compartan un lado.', 'Sin diagonales, sin encimar fichas y sin tapar los huecos.', 'Si un tablero no se puede cubrir, explica por qué.'],
    hints: ['Colorea el tablero como uno de ajedrez. ¿Qué colores cubre un dominó?', 'Antes de colocar nada, cuenta los cuadros oscuros y claros que quedan en cada tablero.'],
    solution: ['Si faltan dos vecinos en la fila de arriba: pon un dominó en los dos cuadros que quedan en esa fila.', 'En cada una de las otras tres filas caben dos dominós horizontales. Son 7 en total y cubren el tablero.', 'Si faltan dos esquinas opuestas: es imposible, sin importar cómo los acomodes.'],
    why: ['Cada dominó cubre un cuadro oscuro y uno claro, así que 7 dominós necesitan 7 de cada color. Las esquinas opuestas son del mismo color y, al quitarlas, quedan 8 de uno y 6 del otro.', 'El mismo argumento resuelve la versión completa de 8 × 8, conocida como el problema del tablero mutilado. Tener la misma cantidad de cada color no garantiza que se pueda cubrir; por eso en el segundo tablero hay que mostrar un acomodo.']
  },
  sums: {
    name: 'Triángulo mágico: coloca del 1 al 6 con lados iguales',
    title: 'Triángulo mágico del 1 al 6: lados con la misma suma',
    description: 'Coloca los números del 1 al 6 en un triángulo para que cada lado sume 9, 10, 11 o 12. Juega en línea y mira una solución para cada suma.',
    puzzle: ['Un triángulo tiene un lugar en cada esquina y otro a la mitad de cada lado. Usa una vez cada número del 1 al 6 para que los tres números de cada lado sumen lo mismo: 9, 10, 11 o 12.'],
    rules: ['Intercambia dos números cualesquiera para cambiar el acomodo.', 'Elige la suma que buscas. Los tres lados deben cumplirla.'],
    hints: ['Cada esquina pertenece a dos lados, así que sus números cuentan doble.', 'Para que cada lado sume 10, las tres esquinas deben sumar 9. ¿Qué tres números podrían ser?'],
    solution: ['Suma 9: esquinas 1, 2 y 3. Pon el 6 entre 1 y 2, el 4 entre 2 y 3, y el 5 entre 1 y 3.', 'Suma 10: esquinas 1, 3 y 5. Los lados son 1 + 6 + 3, luego 3 + 2 + 5 y luego 1 + 4 + 5.', 'Suma 11: esquinas 2, 4 y 6. Pon el 5 entre 2 y 4, el 1 entre 4 y 6, y el 3 entre 2 y 6.', 'Suma 12: esquinas 4, 5 y 6. Pon el 3 entre 4 y 5, el 1 entre 5 y 6, y el 2 entre 4 y 6.'],
    why: ['Los números del 1 al 6 suman 21. Al sumar los tres lados, las esquinas se cuentan dos veces, así que 3 × suma de un lado = 21 + suma de las esquinas.', 'Las esquinas suman al menos 6 y como máximo 15, por lo que cada lado debe sumar entre 9 y 12. Las cuatro sumas son posibles.']
  },
  bridge: {
    name: 'El problema del puente y la antorcha: 4 personas, 17 minutos',
    title: 'El problema del puente: cruzar en 17 minutos',
    description: 'Cuatro personas tardan 1, 2, 5 y 10 minutos en cruzar un puente con una sola lámpara. Crúzalas en 17 minutos. Juega en línea, con pistas y solución.',
    puzzle: ['Cuatro personas deben cruzar un puente de noche. Solas tardan 1, 2, 5 y 10 minutos. El puente aguanta a dos personas como máximo y comparten una lámpara que debe ir en cada cruce. Haz que todas lleguen en 17 minutos o menos.'],
    rules: ['Cruzan una o dos personas a la vez, siempre con la lámpara.', 'Una pareja camina al paso de la persona más lenta.', 'Alguien tiene que regresar la lámpara, y ese tiempo cuenta.'],
    hints: ['Si la persona más rápida acompaña siempre a las demás, tardan 19 minutos. ¿Dónde se pierden esos dos minutos?', 'Las personas de 5 y de 10 minutos son las más lentas. ¿Y si cruzan juntas?'],
    solution: ['Cruzan 1 y 2. (2 minutos)', '1 regresa con la lámpara. (Van 3 minutos)', 'Cruzan juntas 5 y 10. (Van 13 minutos)', '2 regresa con la lámpara. (Van 15 minutos)', 'Cruzan otra vez 1 y 2. (17 minutos)'],
    why: ['El total es 2 + 1 + 10 + 2 + 2 = 17. Como 5 y 10 cruzan juntas, los 5 minutos nunca se pagan aparte.', 'El truco es tener a alguien rápido esperando del otro lado para regresar la lámpara. Por eso 1 y 2 cruzan primero. Una búsqueda exhaustiva de todos los planes confirma que ninguno baja de 17.']
  },
  takeaway: {
    name: 'El juego de las 21 fichas: cómo ganar siempre',
    title: 'El juego de las 21 fichas (Nim): estrategia ganadora',
    description: 'Toma 1, 2 o 3 fichas de un montón de 21. Gana quien toma la última. Juega en línea contra un rival perfecto y aprende la estrategia ganadora.',
    puzzle: ['Hay 21 fichas en la mesa y tú empiezas. Tú y la computadora se turnan para quitar 1, 2 o 3. Gana quien toma la última. ¿Puedes vencer a un rival que nunca se equivoca?'],
    rules: ['En tu turno toma 1, 2 o 3 fichas. No puedes pasar.', 'Gana quien toma la última ficha.'],
    hints: ['Piensa al revés. Si quedan 4 fichas y le toca a la computadora, ¿quién gana?', 'Si recibir 4 es malo, ¿qué pasa con 8 y con 12?'],
    solution: ['Toma 1 ficha y deja 20.', 'Después responde a cada jugada para que entre los dos quiten 4: a 1 respondes con 3, a 2 con 2 y a 3 con 1.', 'El montón pasa por 20, 16, 12, 8, 4 y 0, y tú tomas la última.'],
    why: ['Desde un múltiplo de 4, cualquier jugada de 1, 2 o 3 se puede completar hasta 4. Quien recibe un múltiplo de 4 siempre va un paso atrás.', 'Es una forma sencilla del juego Nim. Si se pueden tomar hasta m fichas, hay que dejar múltiplos de m + 1. Si el montón empezara con 20 fichas, ganaría quien juega en segundo lugar.']
  },
  path: {
    name: 'Dibujo de un solo trazo: recorre 7 flechas sin repetir',
    title: 'Acertijo de un solo trazo: 7 flechas en un camino',
    description: 'Recorre las 7 flechas entre 5 puntos en un solo camino, usando cada una una vez. Juega en línea y aprende a encontrar el punto de partida.',
    puzzle: ['Cinco puntos, de A a E, están unidos por 7 flechas: A→B, B→C, C→A, A→D, D→C, C→E y E→D. Recórrelas todas en un solo camino, usando cada una exactamente una vez.'],
    rules: ['Empieza en cualquier punto y sigue siempre el sentido de la flecha.', 'Puedes pasar varias veces por un punto, pero no repetir una flecha.'],
    hints: ['Cuenta las flechas que salen y las que entran en cada punto. ¿Cuáles no están equilibrados?', 'Un punto con una flecha de salida extra es un buen lugar para empezar.'],
    solution: ['Empieza en A, que tiene dos flechas de salida y una de entrada.', 'Sigue A → B → C → A → D → C → E → D.', 'Terminas en D, que tiene una flecha de salida y dos de entrada.'],
    why: ['Cada vez que pasas por un punto usas una flecha de entrada y una de salida, así que los puntos intermedios deben estar equilibrados. Solo el inicio puede tener una salida extra y solo el final una entrada extra. Por eso A va primero y D al último.', 'En matemáticas se llama camino euleriano, por Leonhard Euler y su estudio de los siete puentes de Königsberg. Este acertijo tiene tres caminos completos, y todos van de A a D.']
  },
  search: {
    name: 'Adivina el número del 1 al 64 con 6 preguntas',
    title: 'Adivina el número del 1 al 64: búsqueda binaria',
    description: 'Hay un número oculto del 1 al 64. Encuéntralo preguntando solo “¿Es mayor que este?”. Juega en línea y mira por qué seis preguntas bastan siempre.',
    puzzle: ['Hay un número entero oculto entre 1 y 64. Lo único que puedes preguntar es “¿Es mayor que este número?”. Reduce las opciones hasta dejar una sola.'],
    rules: ['Escribe un número dentro del intervalo actual.', 'La respuesta es “mayor” o “no mayor”. Nunca te dice si acertaste.', 'Terminas cuando queda un solo número.'],
    hints: ['Preguntar por el 10 es una apuesta: un “no” ayuda mucho y un “sí” casi nada. ¿Qué pregunta ayuda igual con cualquier respuesta?', 'Parte el intervalo a la mitad cada vez.'],
    solution: ['Pregunta si es mayor que 32. Con cualquier respuesta quedan 32 números.', 'Sigue preguntando por la mitad de lo que queda.', 'El intervalo se reduce así: 64 → 32 → 16 → 8 → 4 → 2 → 1. La sexta respuesta deja un solo número.'],
    why: ['Seis respuestas de sí o no distinguen como máximo 2⁶ = 64 casos, así que ningún método puede garantizar que lo logra en cinco.', 'Esto es la búsqueda binaria, la misma idea que usan las computadoras para buscar en una lista ordenada. Del 1 al 100 se necesitan 7 preguntas, y para un millón de números bastan 20.']
  },
  logic: {
    name: 'Acertijo lógico: ordena cinco objetos con cinco pistas',
    title: 'Acertijo lógico: 5 objetos y 5 pistas',
    description: 'Ordena una concha, una hoja, una pluma, una piedra y una lente con cinco pistas. Juega en línea este acertijo lógico, con ayuda y razonamiento completo.',
    puzzle: ['Una concha, una hoja, una pluma, una piedra y una lente están en una fila de cinco lugares. Usa estas pistas para encontrar el orden:', 'La concha está inmediatamente a la izquierda de la hoja. La pluma está en algún lugar a la izquierda de la lente. La piedra no está en ningún extremo. Hay exactamente un objeto entre la pluma y la concha. La hoja está en algún lugar a la izquierda de la piedra.'],
    rules: ['Cada objeto ocupa un lugar, numerado del 1 al 5 desde la izquierda.', '“Inmediatamente a la izquierda” significa junto. “A la izquierda” solo significa un número menor.', 'Las cinco pistas deben cumplirse a la vez.'],
    hints: ['La concha y la hoja se mueven como un bloque. ¿En cuántos lugares cabe?', 'La piedra va a la derecha de la hoja y no al final. Queda poco espacio.'],
    solution: ['Con la concha en 1 y la hoja en 2, la pluma está a dos lugares de la concha: va en 3.', 'La piedra está a la derecha de la hoja pero no al final: va en 4.', 'La lente ocupa el 5, a la derecha de la pluma. El orden es concha, hoja, pluma, piedra, lente.'],
    why: ['Es la única respuesta. Con la concha en 2, la pluma va en 4 y la lente en 5, y la piedra termina en un extremo. Con la concha en 3 o 4, no queda un lugar interior a la derecha de la hoja para la piedra.', 'Si empiezas por la pista que más limita, aquí la pareja unida, solo revisas cuatro casos en lugar de los 120 órdenes posibles.']
  },
  probability: {
    name: 'Dos dados de cuatro caras: ¿suma de al menos 6 o dobles?',
    title: 'Probabilidad con dos dados: suma de 6 o más, o dobles',
    description: 'Lanza dos dados de cuatro caras. ¿Cuál es la probabilidad de que sumen al menos 6 o salgan iguales? Cuéntala en una cuadrícula en línea.',
    puzzle: ['Lanza dos dados justos de cuatro caras, numerados del 1 al 4. ¿Cuál es la probabilidad exacta de que la suma sea al menos 6 o de que salgan iguales?'],
    rules: ['Cada casilla de una cuadrícula de 4 × 4 es un resultado: primero un dado y luego el otro.', 'Elige todas las casillas que cumplen y escribe la probabilidad como fracción.', 'La “o” incluye los resultados que cumplen ambas condiciones, pero cada casilla cuenta una sola vez.'],
    hints: ['(2, 4) y (4, 2) son resultados distintos. Las 16 casillas son igual de probables.', 'Marca primero las sumas de 6 o más y luego agrega solo los dobles que falten.'],
    solution: ['Sumas de al menos 6: (2, 4), (3, 3), (3, 4), (4, 2), (4, 3) y (4, 4). Son 6 casillas.', 'Dobles: (1, 1), (2, 2), (3, 3) y (4, 4). Son 4 casillas, y 2 ya estaban contadas.', 'El total es 6 + 4 − 2 = 8 casillas de 16, así que la probabilidad es 8/16 = 1/2.'],
    why: ['Al sumar los dos grupos, (3, 3) y (4, 4) se cuentan dos veces, así que esa parte se resta una vez. Es la regla de inclusión y exclusión: P(A o B) = P(A) + P(B) − P(A y B).', 'La respuesta sale de contar resultados igual de probables, por eso es exacta. Lanzar dados reales solo se acercaría a ella.']
  },
  sorting: {
    name: 'Red de ordenamiento: ordena 4 números con 5 comparaciones',
    title: 'Red de ordenamiento: 4 números, 5 comparaciones',
    description: 'Diseña cinco comparaciones fijas que ordenen cualquier grupo de cuatro números. Arma y prueba tu red en línea, y mira por qué cuatro no alcanzan.',
    puzzle: ['Cuatro líneas llevan un número cada una. Planea como máximo cinco comparaciones que ordenen cuatro números cualesquiera, de arriba abajo y de menor a mayor. El plan se fija antes y no puede depender de los números.'],
    rules: ['Una comparación toma dos líneas, pone el número menor en la de arriba y el mayor en la de abajo.', 'Las otras dos líneas quedan igual.', 'Tu plan debe funcionar con cualquier entrada.'],
    hints: ['Empieza con dos parejas separadas: 1–2 y 3–4. ¿Qué sabes ahora?', 'Después, una comparación encuentra el menor de todos y otra encuentra el mayor.'],
    solution: ['Compara 1–2 y 3–4. El menor de cada pareja queda en las líneas 1 y 3.', 'Compara 1–3. El menor de todos queda en la línea 1.', 'Compara 2–4. El mayor queda en la línea 4.', 'Compara 2–3 para ordenar los dos de en medio. El plan completo es 1–2, 3–4, 1–3, 2–4, 2–3.'],
    why: ['Cuatro números pueden llegar en 24 órdenes. Cuatro comparaciones tienen como máximo 2⁴ = 16 combinaciones de resultados, muy pocas para distinguir los 24. Por eso cinco es el mínimo.', 'Para revisar un plan basta con probar ceros y unos: si ordena esas 16 entradas, ordena cualquier número. Se conoce como el principio cero-uno. Las redes de ordenamiento se usan en hardware y chips gráficos porque cada paso se conoce de antemano.']
  },
  schedule: {
    name: 'Acertijo de planificación: cinco tareas en dos estaciones',
    title: 'Planificación: 5 tareas en 2 estaciones, menor tiempo',
    description: 'Cinco tareas, dos estaciones de trabajo y algunas tareas que deben esperar a otras. Encuentra en línea el plan más corto y conoce la ruta crítica.',
    puzzle: ['Dos estaciones de trabajo se reparten cinco tareas. A tarda 3 unidades de tiempo y B tarda 2. C tarda 2 y debe esperar a A. D tarda 4 y debe esperar a A. E tarda 3 y debe esperar a B y a C. ¿Qué tan pronto puede terminarse todo?'],
    rules: ['Cada estación hace una tarea a la vez, sin pausas.', 'Una tarea solo empieza cuando ya terminó todo lo que espera.', 'Las dos estaciones pueden trabajar al mismo tiempo.'],
    hints: ['Hay 14 unidades de trabajo, así que dos estaciones necesitan al menos 7. ¿De verdad se puede en 7?', 'Sigue la cadena A, C, E. Esas tres nunca pueden hacerse a la vez.'],
    solution: ['La estación 1 hace A de 0 a 3 y luego D de 3 a 7.', 'La estación 2 hace B de 0 a 2, espera, y luego hace C de 3 a 5 y E de 5 a 8.', 'Todo termina en el tiempo 8.'],
    why: ['La cadena A, C, E tarda 3 + 2 + 3 = 8 unidades sin importar cuántas estaciones haya. Como 8 sí se logra, es lo mejor posible.', 'En la gestión de proyectos, esa cadena más larga se llama ruta crítica. Para terminar antes hay que acortar algo de esa ruta. Ayudar en otra parte no cambia nada.']
  },
  coloring: {
    name: 'Coloreo de grafos: ¿cuántos colores necesita una rueda?',
    title: 'Coloreo de grafos: una rueda de 6 puntos',
    description: 'Colorea seis puntos sin que dos puntos unidos tengan el mismo color. Juega en línea y descubre por qué esta rueda necesita exactamente cuatro.',
    puzzle: ['Los puntos A a E forman un círculo, y F, en el centro, está unido a los cinco. Colorea los seis puntos sin que dos puntos unidos compartan color. ¿Cuál es el menor número de colores?'],
    rules: ['Dos puntos unidos directamente por una línea deben tener colores distintos.', 'Los puntos que no están unidos pueden compartir color.'],
    hints: ['Empieza por el círculo. ¿Alcanza con alternar dos colores para dar la vuelta a cinco puntos?', 'F toca todos los puntos del círculo. ¿Puede repetir alguno de sus colores?'],
    solution: ['Colorea el círculo: A es 1, B es 2, C es 1 y D es 2.', 'E está entre D y A, así que necesita un tercer color.', 'F toca a todos, así que necesita un cuarto. La respuesta es 4 colores.'],
    why: ['Alternar dos colores solo funciona en un círculo con un número par de puntos. Cinco es impar, así que el círculo solo ya necesita tres, y el centro siempre pide uno más.', 'El mismo razonamiento resuelve choques reales, como los horarios de exámenes: dos materias con alumnos en común no pueden ir a la misma hora. El teorema de los cuatro colores dice que cualquier mapa plano se puede colorear con cuatro. Esta rueda muestra que tres no siempre alcanzan.']
  },
  fractions: {
    name: 'Fracciones egipcias: forma 5/6 con tres piezas',
    title: 'Fracciones egipcias: forma 5/6 con 3 fracciones',
    description: 'Elige tres fracciones unitarias distintas, de 1/2 a 1/12, que sumen exactamente 5/6. Juega en línea y mira por qué solo hay una respuesta.',
    puzzle: ['Tienes las fracciones 1/2, 1/3, 1/4 y así hasta 1/12, una de cada una. Elige exactamente tres que sumen 5/6.'],
    rules: ['Usa exactamente tres fracciones distintas.', 'La suma debe ser exactamente 5/6, no solo aproximarse.'],
    hints: ['1/2 + 1/3 ya es 5/6, pero son solo dos piezas. ¿Podrías partir una de ellas?', 'Escribe todo en doceavos. 5/6 son 10/12.'],
    solution: ['Parte de 1/2 + 1/3 = 5/6.', 'Divide 1/3 en dos fracciones unitarias distintas: 1/3 = 1/4 + 1/12.', 'La respuesta es 1/2 + 1/4 + 1/12. En doceavos: 6/12 + 3/12 + 1/12 = 10/12 = 5/6.'],
    why: ['La respuesta debe incluir 1/2, porque las tres fracciones más grandes sin ella, 1/3 + 1/4 + 1/5, solo llegan a 47/60, y 5/6 son 50/60. Las otras dos deben sumar 1/3, y 1/4 + 1/12 es la única pareja de fracciones distintas del conjunto que lo logra.', 'Las sumas de fracciones unitarias distintas se llaman fracciones egipcias, porque así escribían las fracciones los escribas del antiguo Egipto.']
  },
  reflection: {
    name: 'Acertijo de topología: pega los bordes y cuenta las asas',
    title: 'Acertijo de topología: de un cuadrado a un toro',
    description: 'Pega los bordes iguales de un cuadrado o un octágono y averigua qué superficie resulta. Juega en línea y reconoce un toro contando V − E + F.',
    puzzle: ['Imagina una hoja flexible con flechas y letras en los bordes. Pega cada par de letras iguales, cola con cola y punta con punta. ¿Qué esquinas se vuelven el mismo punto y cuántas asas tiene la superficie cerrada?', 'Hay tres hojas: un cuadrado y dos octágonos.'],
    rules: ['Puedes doblar y estirar la hoja, pero no cortarla ni perforarla.', 'Primero agrupa las esquinas que se juntan en un punto.', 'Luego elige el número de asas. Una esfera tiene 0 y una dona tiene 1.'],
    hints: ['Sigue una esquina a la vez. Cada borde pegado te dice con qué otra esquina se junta.', 'Después de pegar, cada pareja de bordes cuenta como un solo borde y toda la hoja cuenta como una cara.'],
    solution: ['Cuadrado: las 4 esquinas se vuelven un punto y quedan 2 bordes. 1 − 2 + 1 = 0, así que hay un asa: es una dona.', 'Primer octágono: las esquinas se vuelven 3 puntos y quedan 4 bordes. 3 − 4 + 1 = 0, otra vez un asa.', 'Segundo octágono: las 8 esquinas se vuelven un punto y quedan 4 bordes. 1 − 4 + 1 = −2, así que hay dos asas.'],
    why: ['En superficies cerradas como estas, puntos menos bordes más caras siempre da 2 − 2g, donde g es el número de asas. Ese número se llama característica de Euler.', 'Los dos octágonos tienen ocho lados y aun así forman superficies distintas. Lo que decide el resultado es el orden de las letras, no la forma de la hoja.']
  }
};
