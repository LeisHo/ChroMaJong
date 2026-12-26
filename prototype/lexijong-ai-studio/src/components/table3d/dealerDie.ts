import * as THREE from 'three';
import { FACES, plainDie } from './diceRoll.ts';

/**
 * The die that decides who deals first: a cube with one side per player, in that player's color. The color on top deals.
 * The other two sides, opposite each other, are blank: then it is thrown again.
 */
/** By seat (0 = you, then counterclockwise): the tile color that goes with the player's color. */
export const DEALER_COLORS = ['yellow', 'green', 'red', 'blue'];
/** By side 1 to 6: the seat, or null for a blank. */
export const DEALER_SIDES: Array<number | null> = [0, 1, null, null, 3, 2];
const dirOf = (side: number): THREE.Vector3 => FACES[FACES.findIndex(([, v]) => v === side)][0];
export const seatSide = (seat: number): THREE.Vector3 => dirOf(DEALER_SIDES.indexOf(seat) + 1);
export const blankSide = (): THREE.Vector3 => dirOf(Math.random() < 0.5 ? 3 : 4);

/** Lying flat with this seat's side on top, its picture upright for you. */
export function dealerPose(seat: number): THREE.Quaternion {
  const up = new THREE.Vector3(0, 1, 0), dir = seatSide(seat), q = new THREE.Quaternion().setFromUnitVectors(dir, up);
  // The top edge of the picture, see `plainDie`.
  const edge = up.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir)).applyQuaternion(q);
  return new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(edge.x, edge.z) * -1 + Math.PI).multiply(q);
}
export const dealerDie = (): THREE.Group => plainDie(null);
