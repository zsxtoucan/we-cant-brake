import { Builder, Route } from './Layout';
import { crystalCave, oldMine } from './Mines1';
import { factory, iceCave, lavaPit } from './Mines2';
import { abyss, collapse, waterway } from './Mines3';

// 整條路線：一區一區接起來。改各區的數字就能改地圖，伺服器與每台電腦會搭出一樣的路。

function dig() {
    const b = new Builder('eight-mines', 'eight-mines-1');
    for (const area of [oldMine, crystalCave, iceCave, waterway, factory, lavaPit, abyss, collapse]) area(b);
    b.wall(b.s - 0.4, b.wide / 2);
    b.stops[b.stops.length - 1].name = '終點';
    return b;
}

export const ROUTE: Route = dig();
/** 可以從哪些存點出發：有名字的，不含終點。 */
export const STARTS = ROUTE.stops.map((_, k) => k).filter((k) => ROUTE.stops[k].name && k < ROUTE.stops.length - 1);
