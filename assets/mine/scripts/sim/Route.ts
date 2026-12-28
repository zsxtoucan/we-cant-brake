import { Builder, Route } from './Layout';
import { highs } from './Highs';
import { crystalCave, oldMine } from './Mines1';
import { factory, iceCave, lavaPit } from './Mines2';
import { abyss, collapse, waterway } from './Mines3';
import { lay } from './Traps';
import { trial } from './Trial';

// 整條路線：一區一區接起來。改各區的數字就能改地圖，伺服器與每台電腦會搭出一樣的路。

function dig(name: string, version: string, ...areas: ((b: Builder) => void)[]): Route {
    const b = new Builder(name, version);
    for (const area of areas) area(b);
    b.wall(b.s - 0.4, b.wide / 2);
    b.settle();
    lay(b);
    b.expose();
    b.stops[b.stops.length - 1].name = '終點';
    return b;
}

/** 14.4 公里的八個礦區 */
export const ROUTE = dig('八個礦區', 'eight-mines-4', oldMine, crystalCave, iceCave, waterway, factory, lavaPit, abyss, collapse);
/** 1 公里試玩路線 */
export const TRIAL = dig('試玩路線', 'trial-9', trial);
/** 2.4 公里的高低礦坑：丘陵、台階、斷口、上下兩層 */
export const HIGHS = dig('高低礦坑', 'highs-3', highs);
/** 房主可以選的路線；順序就是編號 */
export const ROUTES: readonly Route[] = [ROUTE, TRIAL, HIGHS];
/** 連線時核對：能選的路線兩邊都要一樣，連搭出來的東西有幾樣都要相同 */
export const MAPS = ROUTES.map((r) => `${r.version}/${[r.stops, r.slabs, r.holes, r.blocks, r.sweepers, r.blasts].map((q) => q.length).join('.')}`).join('+');

/** 這條路線可以從哪些存點出發：有名字的，不含終點。 */
export function startsOf({ stops }: Route) {
    return stops.map((_, k) => k).filter((k) => stops[k].name && k < stops.length - 1);
}
export const STARTS = startsOf(ROUTE);
