import type { SampleText } from '../../lib/server/sample-content';

export default {
  categories: {
    travel: { title: 'Viajes', intro: 'Luz, agua y largas caminatas.' },
    kitchen: { title: 'Cocina', intro: 'Recetas breves y mejores costumbres.' },
    design: { title: 'Diseño', intro: 'Cosas que merecen una segunda mirada.' },
    guide: { title: 'Guía', intro: 'Cómo funciona este sitio, en dos artículos cortos.' },
  },
  posts: {
    welcome: {
      title: 'Te damos la bienvenida a tu nuevo sitio',
      excerpt: 'Este es un artículo de muestra. Mira el sitio, cambia lo que quieras y elimina las muestras cuando vayas a publicar lo tuyo.',
      tags: ['primeros pasos'],
      alt: 'Crestas nevadas con la primera luz y niebla en los valles',
      body: `
Los artículos, las categorías y las imágenes que ves son muestras. Están aquí para que puedas valorar el diseño con contenido dentro.

## Tres cosas que puedes probar

1. Abre este artículo en el panel y cambia el título. La página cambia en cuanto lo guardas.
2. Elige otro tema en **Apariencia**. Los artículos son los mismos, el sitio parece nuevo.
3. Escribe un borrador propio. Los visitantes no lo ven hasta que lo publicas.

> [!TIP]
> Todo se puede cambiar más adelante: el nombre del sitio, los colores, el menú e incluso la dirección del panel.

## Eliminar las muestras

En la página **Resumen** del panel, elige **Eliminar el contenido de muestra**. Los artículos de muestra, sus categorías y sus imágenes se eliminan de una vez. Un artículo que hayas editado es tuyo y se queda.
`,
    },
    editor: {
      title: 'Qué puedes escribir aquí',
      excerpt: 'Recuadros, tablas, listas de tareas, código y notas al pie: los bloques más útiles del editor en un solo artículo.',
      tags: ['primeros pasos', 'markdown'],
      alt: 'Bloques de madera pintados y apilados sobre una mesa',
      body: `
El editor muestra el texto tal como se verá en el sitio. Por debajo es Markdown sencillo, así que puedes llevarte tus palabras a donde quieras.

## Una lista de tareas

- [x] Poner nombre al sitio
- [x] Elegir un tema
- [ ] Escribir el primer artículo

## Una tabla

| Bloque | Sirve para |
| --- | --- |
| Recuadro | Un consejo o un aviso |
| Tabla | Cosas que comparar |
| Nota al pie | Un detalle que interrumpiría |

> [!NOTE]
> Escribe \`/\` en una línea vacía para ver la lista de bloques.

## Código

\`\`\`js
const minutes = Math.ceil(words / 200);
\`\`\`

> [!DETAILS] Una sección que se abre y se cierra
> Una explicación más larga puede esperar aquí hasta que alguien quiera leerla.

Las notas al pie mantienen corto el texto principal.[^1]

[^1]: Como esta.
`,
    },
    dunes: {
      title: 'Caminar por las dunas: luz, arena y calzado',
      excerpt: 'Sal temprano, sigue las crestas y lleva más agua de la que crees necesitar.',
      tags: ['luz', 'caminar'],
      alt: 'Dunas de crestas afiladas con el sol bajo',
      body: `
Las dunas se ven mejor cuando el sol está bajo. En la primera y la última hora del día cada onda proyecta su sombra, y la arena está lo bastante fresca para caminar.

## Sigue la cresta

La cara que mira al viento es firme; la resguardada, blanda. Por la cresta te hundes menos y ves más.

## Qué llevar

- Más agua de la que esperas beber
- Un pañuelo ligero contra el viento
- Calzado que cubra el tobillo
- Un teléfono cargado y un mapa que funcione sin conexión

> [!WARNING]
> El viento borra las huellas enseguida. Elige un punto de referencia antes de salir y di a alguien cuándo volverás.
`,
    },
    sea: {
      title: 'La hora antes de que oscurezca, junto al mar',
      excerpt: 'Por qué la luz cambia tan rápido al atardecer y cómo captarla con cualquier cámara.',
      tags: ['luz', 'fotografía'],
      alt: 'El sol justo sobre el horizonte y un mar oscuro y rizado',
      body: `
Cuando el sol está cerca del horizonte, su luz atraviesa mucho más aire que al mediodía. La mayor parte del azul se dispersa por el camino; quedan el rojo y el dorado.

## Un plan sencillo

1. Llega cuarenta minutos antes y busca algo para el primer plano: una roca, un muelle, una ola.
2. Mantén la cámara recta. Un horizonte torcido es lo primero que se nota.
3. Ajusta la exposición para el cielo. El agua oscura se aclara después con facilidad; un cielo quemado no se recupera.
4. Quédate tras la puesta de sol. Los colores más suaves suelen llegar entre diez y veinte minutos después.

Y date la vuelta una vez: quizá la mejor foto esté en lo que la luz toca a tu espalda.
`,
    },
    citrus: {
      title: 'Una ensalada de cítricos en diez minutos',
      excerpt: 'Dos naranjas, un limón y un poco de paciencia con el cuchillo.',
      tags: ['recetas', 'rápido'],
      alt: 'Un cuenco de naranjas y limones sobre una mesa azul, con dos mitades delante',
      body: `
## Para dos personas

- 2 naranjas
- 1 limón
- 1 cucharadita de miel
- 1 cucharada de aceite de oliva
- Unas hojas de menta y una pizca de sal

## Preparación

1. Corta la base y la parte superior de las naranjas, ponlas de pie y retira la piel de arriba abajo.
2. Corta la fruta en rodajas del grosor de un lápiz. Guarda el jugo.
3. Mezcla ese jugo con la miel, el aceite, la sal y el jugo de medio limón.
4. Viértelo sobre la fruta, añade la menta y espera cinco minutos.

> [!TIP]
> La sal realza el dulzor de las naranjas. Basta una pizca.
`,
    },
    coffee: {
      title: 'Mejor café con tres pequeños cambios',
      excerpt: 'No hace falta otra máquina: una báscula, granos frescos y algo de paciencia hacen casi todo el trabajo.',
      tags: ['café', 'costumbres'],
      alt: 'Una taza moteada de café sobre una mesa de madera, junto a dos libros y una cuchara',
      body: `
Casi todos los cafés que decepcionan tienen una causa sencilla. Cambia una sola cosa cada vez y prueba la diferencia.

## 1. Pésalo

Empieza con 15 gramos de café por cada 250 gramos de agua. ¿Queda flojo? Añade un gramo la próxima vez.

## 2. Muele justo antes de prepararlo

El café molido pierde pronto su aroma. Si no tienes molinillo, compra bolsas pequeñas y ciérralas bien.

## 3. Deja reposar el agua

Retira el agua del fuego y espera medio minuto antes de verterla.

| Sabe | Prueba |
| --- | --- |
| Ácido | Una molienda más fina |
| Amargo | Una molienda más gruesa |
| Plano | Granos más frescos |
`,
    },
    stairs: {
      title: 'Lo que una escalera puede enseñarte sobre diseño',
      excerpt: 'Nadie se fija en una buena escalera. Con una buena página pasa lo mismo.',
      tags: ['arquitectura', 'diseño'],
      alt: 'Una escalera de color terracota con un jarrón azul en lo alto y un arco detrás',
      body: `
Nadie piensa en una escalera que funciona. El pie encuentra cada escalón sin mirar, porque todos tienen la misma altura que el anterior.

## Ritmo

Basta un escalón un poco más alto para que la gente tropiece. Una página o un formulario no son distintos: marca un ritmo y mantenlo.

## Un lugar para descansar

Las escaleras largas tienen rellanos. Los textos largos también los necesitan: un título, una imagen, una línea en blanco.

## Un motivo para subir

A través del arco de la imagen solo se ve una forma azul oscuro, y quieres saber qué hay detrás. Da a la gente algo que le apetezca descubrir.
`,
    },
    window: {
      title: 'Una pared, una ventana, una tarde',
      excerpt: 'Un pequeño ejercicio para mirar: observa cómo avanza la luz por una pared y anota lo que cambia.',
      tags: ['luz', 'diseño'],
      alt: 'Luz de una ventana en una pared naranja, detrás de un jarrón con una rama verde',
      body: `
Elige una pared a la que le dé el sol por la tarde. Pon un solo objeto delante y míralo cada media hora.

## Qué anotar

- Dónde está el borde de la luz
- De qué color es la sombra (rara vez es gris)
- Qué notas ahora que antes no veías

## Para qué sirve

Un color cambia con la luz que le llega. Después de una tarde ya no eliges un color por su nombre, sino por cómo se ve en el lugar donde va a estar.
`,
    },
  },
} satisfies SampleText;
