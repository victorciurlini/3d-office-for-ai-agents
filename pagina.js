// Só duas coisas: copiar os comandos e gravar o idioma antes de abrir a demo. Sem este arquivo a página funciona.
(function () {
  var botao = document.querySelector('.copiar');
  var comandos = document.getElementById('comandos');
  var retorno = document.querySelector('.retorno');
  if (botao && comandos && navigator.clipboard) {
    botao.hidden = false;
    botao.addEventListener('click', function () {
      retorno.textContent = '';
      navigator.clipboard.writeText(comandos.textContent.trim()).then(
        function () { retorno.textContent = botao.getAttribute('data-ok'); },
        function () { retorno.textContent = botao.getAttribute('data-falha'); });
    });
  }
  var demos = document.querySelectorAll('[data-idioma]');
  var gravar = function () { try { localStorage.setItem('escritorio.idioma', this.getAttribute('data-idioma')); } catch (e) { /* sem armazenamento */ } };
  // click cobre o teclado; auxclick cobre o botão do meio (abrir em outra aba)
  for (var i = 0; i < demos.length; i++) { demos[i].addEventListener('click', gravar); demos[i].addEventListener('auxclick', gravar); }
})();
