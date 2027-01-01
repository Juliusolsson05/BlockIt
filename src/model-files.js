// Chrome crashes when an extension opens a file of its own of 2 GB or more, so big
// files are stored in pieces and put together in memory.
export const PIECE = 512 * 1024 * 1024;
export const SIZES = {
  'tokenizer.json': 19226111, 'tokenizer_config.json': 10070,
  'embed_tokens_q4f16.onnx': 1064, 'embed_tokens_q4f16.onnx_data': 367513600, 'decoder_model_merged_q4f16.onnx': 933554,
  'decoder_model_merged_q4f16.onnx_data': 2065635328, 'decoder_model_merged_q4f16.onnx_data_1': 367513600,
};
export function pieces(name) {
  const size = SIZES[name];
  if (size <= PIECE) return [{ file: name, from: 0, size }];
  return Array.from({ length: Math.ceil(size / PIECE) }, (_, i) => ({ file: `${name}.${i}`, from: i * PIECE, size: Math.min(PIECE, size - i * PIECE) }));
}
