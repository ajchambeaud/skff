async function main() {
  console.log('Hello from {{name}}!');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
