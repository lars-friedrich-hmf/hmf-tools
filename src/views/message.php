<?php /** @var string $title @var string $text @var callable $h */ ?>
<section class="hero hero--small">
  <h1><?= $h($title) ?></h1>
</section>
<section class="panel">
  <p><?= $h($text) ?></p>
  <div class="actions"><a class="btn-ghost" href="/">Zur Startseite</a></div>
</section>
