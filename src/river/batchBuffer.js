// A staging buffer for large meshes. Its logical length follows the written
// data, and finalization hands the renderer an exact, fixed-length array.
export class BatchBuffer {
  constructor(ArrayType) {
    this.ArrayType = ArrayType;
    this.length = 0;
    this.array = new ArrayType(0);
  }
  reserve(count) {
    const length = this.length + count;
    if (length > this.array.length) {
      const grown = new this.ArrayType(Math.max(length, this.array.length * 2, 256));
      grown.set(this.written());
      this.array = grown;
    }
    this.length = length;
    return this.array;
  }
  push(...values) {
    const start = this.length;
    const data = this.reserve(values.length);
    for (let i = 0; i < values.length; i++) data[start + i] = values[i];
  }
  written() {
    return this.array.subarray(0, this.length);
  }
  finish(ArrayType) {
    return new ArrayType(this.written());
  }
}
