/*
 * The official plugin for the Paradisu server. Copyright (C) 2026 Paradisu. https://paradisu.net
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

package net.paradisu.core.animation.bake;

import kr.toxicity.model.api.BetterModelEvaluator;
import kr.toxicity.model.api.animation.keyframe.Keyframe;
import kr.toxicity.model.api.animation.keyframe.KeyframeRuntimeContext;
import org.redlance.mocha.parser.MolangParser;
import org.redlance.mocha.runtime.IsConstantExpression;
import org.redlance.mocha.runtime.MolangInterpreter;

import java.io.IOException;
import java.io.UncheckedIOException;

/**
 * Evaluates the Molang expressions of keyframes. Models are baked when they are loaded, so there is nothing about a
 * player or an entity to query. Ported from BetterModel's {@code BetterModelEvaluatorImpl} (MIT, (c) 2025 toxicity188).
 */
final class MolangEvaluator implements BetterModelEvaluator {
    private final MolangInterpreter<?> molang = MolangInterpreter.standard();

    @Override
    public KeyframeRuntimeContext newContext() {
        return KeyframeRuntimeContext.empty();
    }

    @Override
    public Keyframe compile(String expression) {
        try {
            var compiled = MolangParser.parseAll(expression);
            if (compiled.stream().allMatch(part -> IsConstantExpression.test(part, this.molang.scope()))) {
                return Keyframe.of(this.molang.eval(compiled));
            }
            return context -> this.molang.eval(compiled);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
