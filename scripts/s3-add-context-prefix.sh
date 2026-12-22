#!/usr/bin/env bash
# Moves the S3 keys from evaluations/<date>/... to evaluations/<context>/<date>/...
# (goes with the migration EvaluationArtifactsPartition1796900000002).
#
# Usage: AWS_S3_BUCKET_NAME=<bucket> ./scripts/s3-add-context-prefix.sh [ams|monitor]      (default: ams)
# Steps (each one is a run):
#   1. nothing  -> shows what it would copy (dry run)
#   2. APPLY=1  -> copies to the new prefix (the originals stay)
#   3. CLEAN=1  -> deletes the originals, only if both sides have the same number of objects
# Uses the usual credentials and region of the aws cli (AWS_PROFILE, AWS_REGION, ...).
set -euo pipefail

CTX="${1:-ams}"
case "$CTX" in ams | monitor) ;; *) echo "contexto invalido: $CTX (ams|monitor)" >&2; exit 2 ;; esac
BUCKET="${AWS_S3_BUCKET_NAME:?defina AWS_S3_BUCKET_NAME}"
ROOT="evaluations/"

# Date folders directly under evaluations/ (the ones with a context are skipped)
mapfile -t DATES < <(aws s3api list-objects-v2 --bucket "$BUCKET" --prefix "$ROOT" --delimiter / \
  --query 'CommonPrefixes[].Prefix' --output text | tr '\t' '\n' | grep -vE "^${ROOT}(ams|monitor)/$|^None$|^$" || true)

if [ "${#DATES[@]}" -eq 0 ]; then echo "nada a fazer: nenhuma pasta sem prefixo de contexto"; exit 0; fi
echo "${#DATES[@]} pastas de data -> ${ROOT}${CTX}/  (bucket $BUCKET)"

count() { aws s3api list-objects-v2 --bucket "$BUCKET" --prefix "$1" --query 'length(Contents[])' --output text | sed 's/None/0/'; }

for src in "${DATES[@]}"; do
  dst="${ROOT}${CTX}/${src#"$ROOT"}"
  if [ "${CLEAN:-}" = 1 ]; then
    n_src=$(count "$src"); n_dst=$(count "$dst")
    if [ "$n_src" != "$n_dst" ]; then echo "SALTADO $src: $n_src objetos na origem, $n_dst no destino" >&2; continue; fi
    aws s3 rm "s3://$BUCKET/$src" --recursive --only-show-errors && echo "apagado $src ($n_src)"
  elif [ "${APPLY:-}" = 1 ]; then
    aws s3 cp "s3://$BUCKET/$src" "s3://$BUCKET/$dst" --recursive --only-show-errors && echo "copiado $src -> $dst"
  else
    echo "[dry-run] $src -> $dst ($(count "$src") objetos)"
  fi
done
