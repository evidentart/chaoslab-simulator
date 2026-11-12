export class MinHeap<T> {
  private readonly values: T[] = [];

  constructor(private readonly compare: (left: T, right: T) => number) {}

  get size(): number { return this.values.length; }
  peek(): T | undefined { return this.values[0]; }

  push(value: T): void {
    const values = this.values;
    values.push(value);
    let child = values.length - 1;
    while (child > 0) {
      const parent = Math.floor((child - 1) / 2);
      const parentValue = values[parent];
      if (parentValue === undefined || this.compare(value, parentValue) >= 0) break;
      values[child] = parentValue;
      child = parent;
    }
    values[child] = value;
  }

  pop(): T | undefined {
    const values = this.values;
    const first = values[0];
    const last = values.pop();
    if (first === undefined || last === undefined || values.length === 0) return first;
    let parent = 0;
    while (true) {
      const left = parent * 2 + 1;
      if (left >= values.length) break;
      const right = left + 1;
      let child = left;
      const rightValue = values[right];
      const leftValue = values[left];
      if (leftValue === undefined) throw new Error('Heap invariant violated');
      if (rightValue !== undefined && this.compare(rightValue, leftValue) < 0) child = right;
      const childValue = values[child];
      if (childValue === undefined) throw new Error('Heap invariant violated');
      if (this.compare(last, childValue) <= 0) break;
      values[parent] = childValue;
      parent = child;
    }
    values[parent] = last;
    return first;
  }
}
