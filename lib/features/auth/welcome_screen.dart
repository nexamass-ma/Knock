import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import '../../app/app_controller.dart';
import '../../design/tokens.dart';
import '../../design/widgets/brand.dart';
import '../../design/widgets/kit.dart';
import 'login_screen.dart';
import 'signup_screen.dart';

/// The signed-out landing: animated scenes that play on their own above
/// fixed Create Account / Log In buttons.
///
/// Motion: each scene's hero visual springs in (bubbles pop, coins burst out
/// of the Naira coin, the card flies in tilted, bill tiles drop into place)
/// and keeps floating. The next scene throws the old visual off to the side
/// while the headline cross-fades through a blur.
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

/// How long each scene stays before the next one plays.
const sceneLength = Duration(milliseconds: 4200);

class _Scene {
  const _Scene(this.headline, this.body, this.glow, this.visual);

  /// Headline parts; `true` parts are emphasised.
  final List<(String, bool)> headline;
  final String body;
  final Color glow;
  final Widget Function(double entrance, double ambient) visual;

  String get plain => headline.map((p) => p.$1).join();
}

final List<_Scene> _scenes = [
  _Scene(
    const [('Your money.\n', false), ('One conversation.', true)],
    'Tell Knock what you want. It prices it, you approve, it moves.',
    KnockColors.green,
    (e, a) => _ChatScene(e, a),
  ),
  _Scene(
    const [('Sell ', false), ('crypto & gift cards\n', true), ('for Naira, fast.', false)],
    'Live rates, locked before you confirm. Paid to your wallet in minutes.',
    KnockColors.orange,
    (e, a) => _OrbitScene(e, a),
  ),
  _Scene(
    const [('Airtime, data, bills.\n', false), ('Sorted.', true)],
    'Power, cable, airtime and data in a couple of taps.',
    KnockColors.greenBright,
    (e, a) => _BillsScene(e, a),
  ),
  _Scene(
    const [('A ', false), ('dollar card\n', true), ('for every checkout.', false)],
    'A virtual USD card for shopping and subscriptions. Coming soon.',
    KnockColors.violetMuted,
    (e, a) => _CardScene(e, a),
  ),
];

class _WelcomeScreenState extends State<WelcomeScreen> with TickerProviderStateMixin {
  late final AnimationController _ambient = AnimationController(vsync: this, duration: const Duration(seconds: 12));
  late final AnimationController _progress = AnimationController(vsync: this, duration: sceneLength)
    ..addStatusListener((s) {
      if (s == AnimationStatus.completed) _goTo(_index + 1);
    });
  int _index = 0;
  int _dir = 1;

  @override
  void initState() {
    super.initState();
    _ambient.repeat();
    _progress.forward();
  }

  @override
  void dispose() {
    _ambient.dispose();
    _progress.dispose();
    super.dispose();
  }

  void _goTo(int i, {int dir = 1}) {
    if (!mounted) return;
    setState(() {
      _dir = dir;
      _index = i % _scenes.length;
    });
    _progress.forward(from: 0);
  }

  void _open(Widget screen) {
    if (!context.app.introSeen) context.app.introDone();
    go(context, screen);
  }

  @override
  Widget build(BuildContext context) {
    final message = context.appWatch.sessionMessage;
    final scene = _scenes[_index];
    final calm = MediaQuery.disableAnimationsOf(context);
    if (calm && _ambient.isAnimating) _ambient.stop();
    return Scaffold(
      body: Stack(
        children: [
          // Brand glow that shifts colour with each scene.
          Positioned.fill(
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 900),
              curve: Curves.easeInOut,
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0, -0.42),
                  radius: 0.95,
                  colors: [scene.glow.withValues(alpha: 0.32), scene.glow.withValues(alpha: 0.06), KnockColors.background],
                  stops: const [0, 0.55, 1],
                ),
              ),
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(KnockSpace.gutter, 12, KnockSpace.gutter, 12),
              child: Column(
                children: [
                  const Row(children: [KnockWordmark(size: 20), Spacer(), SandboxPill()]),
                  const SizedBox(height: 14),
                  _Progress(
                    count: _scenes.length,
                    index: _index,
                    progress: _progress,
                    onTap: (i) => _goTo(i, dir: i >= _index ? 1 : -1),
                  ),
                  // Hero visual, headline and line. Swipe to move between scenes.
                  Expanded(
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onHorizontalDragEnd: (d) {
                        final v = d.primaryVelocity ?? 0;
                        if (v < -150) _goTo(_index + 1);
                        if (v > 150) _goTo(_index - 1 + _scenes.length, dir: -1);
                      },
                      child: Column(
                        children: [
                          Expanded(
                            child: ExcludeSemantics(
                              child: AnimatedSwitcher(
                                duration: const Duration(milliseconds: 650),
                                // A fresh closure each build so outgoing scenes
                                // pick up the current direction.
                                transitionBuilder: (child, anim) => _stageTransition(child, anim),
                                layoutBuilder: (current, previous) => Stack(alignment: Alignment.center, children: [...previous, ?current]),
                                child: _SceneHost(key: ValueKey(_index), scene: scene, ambient: _ambient),
                              ),
                            ),
                          ),
                          // Headline: cross-fades through a blur.
                          SizedBox(
                            height: 84,
                            child: AnimatedSwitcher(
                              duration: const Duration(milliseconds: 600),
                              switchInCurve: Curves.easeOut,
                              switchOutCurve: Curves.easeIn,
                              transitionBuilder: (child, anim) => _BlurFade(animation: anim, child: child),
                              layoutBuilder: (current, previous) => Stack(alignment: Alignment.center, children: [...previous, ?current]),
                              child: _Headline(key: ValueKey('h$_index'), scene: scene),
                            ),
                          ),
                          const SizedBox(height: 8),
                          SizedBox(
                            height: 44,
                            child: AnimatedSwitcher(
                              duration: const Duration(milliseconds: 500),
                              child: Text(
                                scene.body,
                                key: ValueKey('b$_index'),
                                textAlign: TextAlign.center,
                                maxLines: 2,
                                style: KnockText.body.copyWith(color: KnockColors.textSecondary, fontSize: 14.5),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (message != null) ...[const SizedBox(height: 12), Note(message, icon: Icons.lock_clock_outlined)],
                  const SizedBox(height: 20),
                  KnockButton(key: const ValueKey('welcome-create'), label: 'Create Account', onPressed: () => _open(const SignupScreen())),
                  const SizedBox(height: 10),
                  KnockButton(
                    key: const ValueKey('welcome-login'),
                    label: 'Log In',
                    style: KnockButtonStyle.ghost,
                    onPressed: () => _open(const LoginScreen()),
                  ),
                  const SizedBox(height: 12),
                  Text('Prototype running on a sandbox. No real money moves.', style: KnockText.micro.copyWith(fontWeight: FontWeight.w400)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Incoming scenes fade up (their own entrance does the rest); outgoing
  /// scenes get thrown off to the side with a slight spin.
  Widget _stageTransition(Widget child, Animation<double> anim) {
    final incoming = child.key == ValueKey(_index);
    if (incoming) {
      return FadeTransition(
        opacity: CurvedAnimation(parent: anim, curve: const Interval(0.25, 1)),
        child: child,
      );
    }
    final dir = _dir;
    return AnimatedBuilder(
      animation: anim,
      child: child,
      builder: (_, c) {
        final t = Curves.easeInCubic.transform(1 - anim.value);
        return Opacity(
          opacity: (1 - t * 1.2).clamp(0.0, 1.0),
          child: Transform.translate(
            offset: Offset(-dir * t * 420, 0),
            child: Transform.rotate(angle: -dir * t * 0.35, child: c),
          ),
        );
      },
    );
  }
}

class _Progress extends StatelessWidget {
  const _Progress({required this.count, required this.index, required this.progress, required this.onTap});
  final int count;
  final int index;
  final Animation<double> progress;
  final ValueChanged<int> onTap;

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: progress,
      builder: (_, _) => Row(
        children: [
          for (var i = 0; i < count; i++)
            Expanded(
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => onTap(i),
                child: Padding(
                  padding: EdgeInsets.fromLTRB(i == 0 ? 0 : 3, 8, i == count - 1 ? 0 : 3, 8),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: SizedBox(
                      height: 4,
                      child: Stack(
                        fit: StackFit.expand,
                        children: [
                          const ColoredBox(color: KnockColors.strokeStrong),
                          FractionallySizedBox(
                            alignment: Alignment.centerLeft,
                            widthFactor: i < index ? 1 : (i == index ? progress.value : 0),
                            child: const ColoredBox(color: KnockColors.green),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Headline extends StatelessWidget {
  const _Headline({super.key, required this.scene});
  final _Scene scene;

  @override
  Widget build(BuildContext context) {
    final base = KnockText.display.copyWith(fontSize: 31, height: 1.12, fontWeight: FontWeight.w400, letterSpacing: -0.9);
    return Text.rich(
      TextSpan(
        children: [
          for (final (text, strong) in scene.headline)
            TextSpan(
              text: text,
              style: strong ? base.copyWith(fontWeight: FontWeight.w700, color: KnockColors.greenBright) : base,
            ),
        ],
      ),
      textAlign: TextAlign.center,
      maxLines: 2,
    );
  }
}

class _BlurFade extends StatelessWidget {
  const _BlurFade({required this.animation, required this.child});
  final Animation<double> animation;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: animation,
      child: child,
      builder: (_, c) {
        final v = animation.value;
        final sigma = (1 - v) * 10;
        return Opacity(
          opacity: v.clamp(0.0, 1.0),
          child: Transform.translate(
            offset: Offset(0, (1 - v) * 10),
            child: sigma < 0.05
                ? c
                : ImageFiltered(
                    imageFilter: ui.ImageFilter.blur(sigmaX: sigma, sigmaY: sigma),
                    child: c,
                  ),
          ),
        );
      },
    );
  }
}

/// Plays a scene's entrance once and feeds it the shared ambient clock.
class _SceneHost extends StatefulWidget {
  const _SceneHost({super.key, required this.scene, required this.ambient});
  final _Scene scene;
  final Animation<double> ambient;

  @override
  State<_SceneHost> createState() => _SceneHostState();
}

class _SceneHostState extends State<_SceneHost> with SingleTickerProviderStateMixin {
  late final AnimationController _in = AnimationController(vsync: this, duration: const Duration(milliseconds: 1700))..forward();

  @override
  void dispose() {
    _in.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: Listenable.merge([_in, widget.ambient]),
      builder: (_, _) => SizedBox.expand(child: widget.scene.visual(_in.value, widget.ambient.value)),
    );
  }
}

// ---------------------------------------------------------------------------
// Motion helpers

/// Progress of a staggered step that starts at [start] and lasts [length]
/// of the entrance, eased with [curve].
double _step(double e, double start, double length, [Curve curve = Curves.easeOutBack]) {
  final t = ((e - start) / length).clamp(0.0, 1.0);
  return curve.transform(t);
}

/// A gentle float, [cycles] full waves per ambient loop.
double _wave(double a, {double cycles = 3, double phase = 0}) => math.sin(2 * math.pi * (a * cycles) + phase);

// ---------------------------------------------------------------------------
// Scene 1: a short chat that settles a trade.

class _ChatScene extends StatelessWidget {
  const _ChatScene(this.e, this.a);
  final double e;
  final double a;

  static const _lines = [
    (true, 'Sell my \$100 gift card'),
    (false, 'Rate is ₦1,180 per \$. You get ₦118,000. Go ahead?'),
    (true, 'Yes, go 👍'),
    (false, 'Done ✓  ₦118,000 is in your wallet.'),
  ];

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Transform.translate(
        offset: Offset(0, 6 * _wave(a)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 320),
          child: Column(mainAxisSize: MainAxisSize.min, children: [for (var i = 0; i < _lines.length; i++) _bubble(i, _lines[i].$1, _lines[i].$2)]),
        ),
      ),
    );
  }

  Widget _bubble(int i, bool mine, String text) {
    final s = _step(e, i * 0.2, 0.32);
    final last = i == _lines.length - 1;
    final bubble = Container(
      constraints: const BoxConstraints(maxWidth: 250),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
      decoration: BoxDecoration(
        color: mine ? KnockColors.green : (last ? const Color(0xFF123A22) : KnockColors.surfaceRaised),
        borderRadius: BorderRadius.only(
          topLeft: const Radius.circular(18),
          topRight: const Radius.circular(18),
          bottomLeft: Radius.circular(mine ? 18 : 4),
          bottomRight: Radius.circular(mine ? 4 : 18),
        ),
        border: mine ? null : Border.all(color: last ? KnockColors.green.withValues(alpha: 0.5) : KnockColors.stroke),
        boxShadow: const [BoxShadow(color: Color(0x55000000), blurRadius: 16, offset: Offset(0, 6))],
      ),
      child: Text(
        text,
        style: TextStyle(
          color: mine ? KnockColors.onGreen : KnockColors.textPrimary,
          fontSize: 14,
          height: 1.3,
          fontWeight: mine || last ? FontWeight.w600 : FontWeight.w400,
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Opacity(
        opacity: s.clamp(0.0, 1.0),
        child: Transform.translate(
          offset: Offset(0, 18 * (1 - s)),
          child: Transform.scale(
            scale: 0.6 + 0.4 * s,
            alignment: mine ? Alignment.bottomRight : Alignment.bottomLeft,
            child: Row(
              mainAxisAlignment: mine ? MainAxisAlignment.end : MainAxisAlignment.start,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                if (!mine) ...[
                  Container(
                    width: 28,
                    height: 28,
                    padding: const EdgeInsets.all(4),
                    decoration: const BoxDecoration(color: KnockColors.surfaceHigh, shape: BoxShape.circle),
                    child: const KnockMark(size: 20),
                  ),
                  const SizedBox(width: 8),
                ],
                Flexible(child: bubble),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Scene 2: coins and gift cards burst out of a Naira coin and orbit it.

class _Token {
  const _Token(this.angle, this.color, {this.glyph, this.icon, this.card = false});
  final double angle;
  final Color color;
  final String? glyph;
  final IconData? icon;
  final bool card;
}

const _tokens = [
  _Token(0.0, Color(0xFFF7931A), glyph: '₿'),
  _Token(1.05, KnockColors.orange, icon: Icons.card_giftcard_rounded, card: true),
  _Token(2.1, Color(0xFF26A17B), glyph: '₮'),
  _Token(3.15, Color(0xFF627EEA), glyph: 'Ξ'),
  _Token(4.2, Color(0xFF8E5BD9), icon: Icons.redeem_rounded, card: true),
  _Token(5.25, Color(0xFF2775CA), glyph: '\$'),
];

class _OrbitScene extends StatelessWidget {
  const _OrbitScene(this.e, this.a);
  final double e;
  final double a;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (_, box) {
        final size = math.min(box.maxWidth, box.maxHeight);
        final rx = size * 0.44;
        final ry = size * 0.17;
        final burst = _step(e, 0.05, 0.6);
        final coinIn = _step(e, 0, 0.4);
        final spin = 2 * math.pi * a;
        final placed = <(double, Widget)>[];
        for (var i = 0; i < _tokens.length; i++) {
          final t = _tokens[i];
          final th = t.angle + spin;
          final depth = math.sin(th); // -1 behind, 1 in front
          final scale = (0.68 + 0.32 * (depth + 1) / 2) * _step(e, 0.05 + i * 0.04, 0.5);
          final pos = Offset(rx * math.cos(th), ry * depth - 10 * _wave(a, cycles: 4, phase: i.toDouble())) * burst;
          // Tilt the orbit a little.
          final tilted = Offset(pos.dx * math.cos(-0.22) - pos.dy * math.sin(-0.22), pos.dx * math.sin(-0.22) + pos.dy * math.cos(-0.22));
          placed.add((
            depth,
            Transform.translate(
              offset: tilted,
              child: Transform.scale(
                scale: scale,
                child: Opacity(opacity: (0.55 + 0.45 * (depth + 1) / 2).clamp(0.0, 1.0), child: _tokenView(t, th)),
              ),
            ),
          ));
        }
        placed.sort((x, y) => x.$1.compareTo(y.$1));
        final behind = placed.where((p) => p.$1 < 0).map((p) => p.$2);
        final front = placed.where((p) => p.$1 >= 0).map((p) => p.$2);
        return Stack(
          alignment: Alignment.center,
          children: [
            ...behind,
            Transform.translate(
              offset: Offset(0, 5 * _wave(a, cycles: 2)),
              child: Transform.scale(
                scale: coinIn,
                child: _NairaCoin(size: size * 0.4, a: a),
              ),
            ),
            ...front,
          ],
        );
      },
    );
  }

  Widget _tokenView(_Token t, double th) {
    if (t.card) {
      return Transform.rotate(
        angle: 0.25 * math.cos(th),
        child: Container(
          width: 62,
          height: 42,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(9),
            gradient: LinearGradient(colors: [t.color, Color.lerp(t.color, Colors.black, 0.35)!], begin: Alignment.topLeft, end: Alignment.bottomRight),
            boxShadow: [BoxShadow(color: t.color.withValues(alpha: 0.4), blurRadius: 14, offset: const Offset(0, 6))],
          ),
          child: Icon(t.icon, color: Colors.white, size: 22),
        ),
      );
    }
    // A coin seen at an angle: squash its width as it turns.
    final face = 0.55 + 0.45 * math.cos(th * 1.5).abs();
    return Transform(
      alignment: Alignment.center,
      transform: Matrix4.diagonal3Values(face, 1, 1),
      child: Container(
        width: 46,
        height: 46,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: RadialGradient(
            colors: [Color.lerp(t.color, Colors.white, 0.3)!, t.color, Color.lerp(t.color, Colors.black, 0.3)!],
            center: const Alignment(-0.3, -0.4),
          ),
          border: Border.all(color: Colors.white.withValues(alpha: 0.35), width: 2),
          boxShadow: [BoxShadow(color: t.color.withValues(alpha: 0.45), blurRadius: 14, offset: const Offset(0, 6))],
        ),
        child: Text(
          t.glyph!,
          style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800, height: 1),
        ),
      ),
    );
  }
}

class _NairaCoin extends StatelessWidget {
  const _NairaCoin({required this.size, required this.a});
  final double size;
  final double a;

  @override
  Widget build(BuildContext context) {
    // Light glints around the rim as the ambient clock turns.
    final glint = Alignment(math.cos(2 * math.pi * a * 2) * 0.6, -0.5 + 0.2 * math.sin(2 * math.pi * a * 2));
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: RadialGradient(center: glint, radius: 0.9, colors: const [Color(0xFF6CF29B), KnockColors.green, Color(0xFF065A25)], stops: const [0, 0.5, 1]),
        border: Border.all(color: const Color(0xFF9CF7BC), width: 3),
        boxShadow: [
          BoxShadow(color: KnockColors.green.withValues(alpha: 0.55), blurRadius: 50, spreadRadius: 4),
          const BoxShadow(color: Color(0x88000000), blurRadius: 20, offset: Offset(0, 14)),
        ],
      ),
      child: Container(
        width: size * 0.78,
        height: size * 0.78,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          border: Border.all(color: Colors.white.withValues(alpha: 0.28), width: 2),
        ),
        child: Text(
          '₦',
          style: TextStyle(color: Colors.white, fontSize: size * 0.46, fontWeight: FontWeight.w800, height: 1),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Scene 3: bill tiles drop into a grid, then a check pops.

class _BillsScene extends StatelessWidget {
  const _BillsScene(this.e, this.a);
  final double e;
  final double a;

  static const _tiles = [
    (Icons.bolt_rounded, 'Power', Color(0xFFFFC233)),
    (Icons.wifi_rounded, 'Data', Color(0xFF5AA9FF)),
    (Icons.phone_iphone_rounded, 'Airtime', KnockColors.greenBright),
    (Icons.live_tv_rounded, 'Cable', KnockColors.orange),
  ];

  @override
  Widget build(BuildContext context) {
    final check = _step(e, 0.62, 0.3);
    final ripple = (a * 4) % 1;
    return Center(
      child: SizedBox(
        width: 250,
        height: 250,
        child: Stack(
          alignment: Alignment.center,
          clipBehavior: Clip.none,
          children: [
            for (var i = 0; i < _tiles.length; i++) _tile(i),
            if (check > 0) ...[
              Opacity(
                opacity: (1 - ripple) * 0.5 * check.clamp(0.0, 1.0),
                child: Container(
                  width: 70 + 90 * ripple,
                  height: 70 + 90 * ripple,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(color: KnockColors.greenBright, width: 2),
                  ),
                ),
              ),
              Transform.scale(
                scale: check,
                child: Container(
                  width: 66,
                  height: 66,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: KnockColors.green,
                    border: Border.all(color: KnockColors.background, width: 5),
                    boxShadow: [BoxShadow(color: KnockColors.green.withValues(alpha: 0.6), blurRadius: 30)],
                  ),
                  child: const Icon(Icons.check_rounded, color: KnockColors.onGreen, size: 34),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _tile(int i) {
    final (icon, label, color) = _tiles[i];
    final s = _step(e, i * 0.1, 0.42);
    final col = i % 2;
    final row = i ~/ 2;
    final target = Offset(col == 0 ? -62 : 62, row == 0 ? -62 : 62);
    final from = Offset(target.dx * 0.4, -260);
    final pos = Offset.lerp(from, target, s)!;
    final bob = 5 * _wave(a, cycles: 3, phase: i * 1.6);
    return Transform.translate(
      offset: pos + Offset(0, bob),
      child: Transform.rotate(
        angle: (1 - s) * (col == 0 ? -0.5 : 0.5),
        child: Opacity(
          opacity: s.clamp(0.0, 1.0),
          child: Container(
            width: 110,
            height: 110,
            decoration: BoxDecoration(
              color: KnockColors.surfaceRaised,
              borderRadius: BorderRadius.circular(26),
              border: Border.all(color: KnockColors.strokeStrong),
              boxShadow: const [BoxShadow(color: Color(0x66000000), blurRadius: 20, offset: Offset(0, 10))],
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Container(
                  width: 46,
                  height: 46,
                  decoration: BoxDecoration(color: color.withValues(alpha: 0.16), shape: BoxShape.circle),
                  child: Icon(icon, color: color, size: 26),
                ),
                const SizedBox(height: 8),
                Text(
                  label,
                  style: const TextStyle(color: KnockColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w600),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Scene 4: a tilted virtual dollar card floats in 3D with a moving sheen.

class _CardScene extends StatelessWidget {
  const _CardScene(this.e, this.a);
  final double e;
  final double a;

  @override
  Widget build(BuildContext context) {
    final s = _step(e, 0, 0.55, Curves.easeOutCubic);
    final pop = _step(e, 0.45, 0.3);
    final sway = _wave(a, cycles: 2);
    final lift = _wave(a, cycles: 3);
    final transform = Matrix4.identity()
      ..setEntry(3, 2, 0.0011)
      ..rotateX(0.42 + 0.05 * lift)
      ..rotateY(-0.32 + 0.14 * sway + (1 - s) * 1.2)
      ..rotateZ(-0.2 + (1 - s) * 0.4);
    return Center(
      child: Stack(
        alignment: Alignment.center,
        clipBehavior: Clip.none,
        children: [
          // Soft shadow on the "floor".
          Transform.translate(
            offset: const Offset(0, 120),
            child: Container(
              width: 220 - 20 * lift,
              height: 26,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(40),
                boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.55 * s), blurRadius: 30, spreadRadius: 4)],
              ),
            ),
          ),
          Transform.translate(
            offset: Offset((1 - s) * 360, -8 * lift + (1 - s) * 80),
            child: Transform.scale(
              scale: 0.7 + 0.3 * s,
              child: Transform(
                alignment: Alignment.center,
                transform: transform,
                child: _DollarCard(sheen: (a * 2) % 1),
              ),
            ),
          ),
          Positioned(
            right: 24,
            top: 40,
            child: Transform.scale(
              scale: pop,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                decoration: BoxDecoration(
                  color: KnockColors.orange,
                  borderRadius: BorderRadius.circular(40),
                  boxShadow: [BoxShadow(color: KnockColors.orange.withValues(alpha: 0.45), blurRadius: 18, offset: const Offset(0, 6))],
                ),
                child: const Text(
                  'Coming soon',
                  style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12.5),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _DollarCard extends StatelessWidget {
  const _DollarCard({required this.sheen});
  final double sheen;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 290,
      height: 182,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(22),
        boxShadow: const [BoxShadow(color: Color(0x99000000), blurRadius: 30, offset: Offset(0, 18))],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(22),
        child: Stack(
          fit: StackFit.expand,
          children: [
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [Color(0xFF0B1A11), Color(0xFF0A4A23), KnockColors.green],
                  stops: [0, 0.6, 1],
                ),
              ),
            ),
            // Orange glow in a corner.
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(center: Alignment(1.1, 1.2), radius: 0.8, colors: [Color(0x88FF5001), Color(0x00FF5001)]),
              ),
            ),
            // Moving light sweep.
            Transform.translate(
              offset: Offset(-420 + 840 * sheen, 0),
              child: Transform.rotate(
                angle: 0.5,
                child: Center(
                  child: Container(
                    width: 60,
                    height: 400,
                    decoration: const BoxDecoration(gradient: LinearGradient(colors: [Color(0x00FFFFFF), Color(0x33FFFFFF), Color(0x00FFFFFF)])),
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      KnockMark(size: 26, tone: KnockMarkTone.white),
                      SizedBox(width: 8),
                      Text(
                        'Knock',
                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 18, letterSpacing: -0.3),
                      ),
                      Spacer(),
                      Icon(Icons.contactless_rounded, color: Colors.white70, size: 24),
                    ],
                  ),
                  const Spacer(),
                  Container(
                    width: 38,
                    height: 28,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(6),
                      gradient: const LinearGradient(colors: [Color(0xFFE9D9A6), Color(0xFFB99B52)]),
                    ),
                  ),
                  const SizedBox(height: 14),
                  const Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(
                        '••••  2048',
                        style: TextStyle(color: Colors.white, fontSize: 16, letterSpacing: 1.5, fontWeight: FontWeight.w600),
                      ),
                      Spacer(),
                      Text(
                        'USD',
                        style: TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: 0.5),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
